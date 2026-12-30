// Runs on the default branch without installing project dependencies. The
// build job has no write token. This job never applies a downloaded patch.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {appendFileSync,readFileSync} from 'node:fs'
import {proposal} from './upgrade-proposal.mjs'
import {validatePin} from './upgrade-discovery.mjs'

const checksum=body=>createHash('sha256').update(body).digest('hex')
function marked({body,verified},head){
  return body+'\n\n<!-- jts-upgrade '+(verified?'verified':'incomplete')+' '+head+' '+checksum(body)+' -->'
}
export function retryable(pr){
  if(!pr.draft||pr.state!=='open'||pr.user.login!=='github-actions[bot]')return false
  const body=pr.body?.replaceAll('\r\n','\n')??''
  const prefix=body.split('\n\n<!-- jts-upgrade ')[0]
  return body===marked({body:prefix,verified:false},pr.head.sha)
}
export function existing(api,repo,branch){
  const head=repo.split('/')[0]+':'+branch
  const prs=api('GET','/pulls?state=all&head='+encodeURIComponent(head))
  return prs.find(p=>p.head.repo?.full_name===repo&&p.head.ref===branch)
}

export function submit(api,{repo,base,sha},plan){
  const {branch,title,files}=plan
  const pr=existing(api,repo,branch)
  if(pr&&(plan.createOnly||!retryable(pr)||!plan.verified||pr.base.ref!==base))
    return {status:'already proposed',url:pr.html_url}
  const ref=base.split('/').map(encodeURIComponent).join('/')
  assert.equal(api('GET','/git/ref/heads/'+ref).object.sha,sha,'Default branch advanced. Retry from its latest commit.')
  const refs=api('GET','/git/matching-refs/heads/'+branch)
  const current=refs.find(r=>r.ref==='refs/heads/'+branch)?.object.sha
  const parent=api('GET','/git/commits/'+sha)
  const treeFor=entries=>api('POST','/git/trees',{base_tree:parent.tree.sha,
    tree:entries.map(([path,content])=>({path,mode:'100644',type:'blob',
      ...content===null?{sha:null}:{content}}))}).sha
  const entries=Object.entries(files)
  const tree=treeFor(entries)
  let head=current
  if(current){
    // Recover a branch created just before a failed PR request. A retry may
    // append the verified ledger to an untouched diagnostic draft only.
    const commit=api('GET','/git/commits/'+current)
    assert.deepEqual(commit.parents.map(p=>p.sha),[sha],'Existing branch has a different base or extra commits')
    if(pr)assert.equal(current,pr.head.sha)
    if(commit.tree.sha!==tree){
      assert(pr&&commit.tree.sha===treeFor(entries.filter(([p])=>p!=='tools/jts-aliases.json')),'Branch contains unrelated edits')
      head=api('POST','/git/commits',{message:'Record verified JTS aliases',tree,parents:[current]}).sha
      api('PATCH','/git/refs/heads/'+branch,{sha:head,force:false})
    }
  }else{
    assert(!pr,'Existing PR lost its head branch')
    head=api('POST','/git/commits',{message:title,tree,parents:[sha]}).sha
    api('POST','/git/refs',{ref:'refs/heads/'+branch,sha:head})
  }
  const body=plan.createOnly?plan.body:marked(plan,head)
  const result=pr?api('PATCH','/pulls/'+pr.number,{body}):api('POST','/pulls',{title,head:branch,base,draft:true,body})
  return {status:pr?'updated':'created',url:result.html_url}
}

export function githubApi(repo){
  return (method,path,data)=>{
    const args=['api','--method',method,'repos/'+repo+path]
    if(data)args.push('--input','-')
    return JSON.parse(execFileSync('gh',args,{input:JSON.stringify(data),encoding:'utf8',maxBuffer:8*1024*1024}))
  }
}

if(import.meta.main){
  const env=process.env
  assert.equal(env.GITHUB_ACTIONS,'true')
  assert(['schedule','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME))
  const {GITHUB_REPOSITORY:repo,GITHUB_SHA:sha,DEFAULT_BRANCH:base}=env
  assert.equal(env.GITHUB_REF,'refs/heads/'+base)
  const pin=JSON.parse(env.JTS_PIN)
  validatePin(pin,JSON.parse(readFileSync('tools/jts-lock.json')).version)
  const api=githubApi(repo)
  if(process.argv.includes('--check')){
    const pr=existing(api,repo,'codex/jts-'+pin.version)
    if(pr)console.log('Existing proposal',pr.html_url)
    appendFileSync(env.GITHUB_OUTPUT,'needed='+(!pr||retryable(pr))+'\n')
  }else{
    const run=env.GITHUB_SERVER_URL+'/'+repo+'/actions/runs/'+env.GITHUB_RUN_ID
    const links={run}
    for(const [key,id] of [['packages',env.PACKAGE_ID],['reference',env.REFERENCE_ID],['evidence',env.EVIDENCE_ID]])if(id){
      assert.match(id,/^\d+$/)
      links[key]=run+'/artifacts/'+id
    }
    const plan=proposal({dir:'target/download',pin,links,verified:!!links.packages&&env.BUILD_RESULT==='success'})
    const result=submit(api,{repo,sha,base},plan)
    console.log(result)
    appendFileSync(env.GITHUB_STEP_SUMMARY,'Draft upgrade '+result.status+' at '+result.url+'\n')
  }
}
