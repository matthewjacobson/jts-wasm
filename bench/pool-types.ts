import { createWorkerPool } from 'jts-wasm/worker-pool'
import type { GeometryTask } from 'jts-wasm/worker'

async function example() {
  const pool = await createWorkerPool({size:4,chunkSize:16,shareModule:true,sharedBuffers:true,overlay:'ng'})
  // @ts-expect-error Unknown algorithm.
  await createWorkerPool({overlay:'unsupported'})
  // @ts-expect-error Numerical overrides require the experimental package.
  await createWorkerPool({size:2,robustArea:true})
  await pool.resize(0)
  await pool.resize(4)
  const shared: boolean = pool.sharedBuffers
  // @ts-expect-error Encoded placement is only for WKB.
  await pool.store('POINT EMPTY',{placement:'encoded'})
  const feature = await pool.store('POINT (1 1)',{placement:'partitioned'})
  const length: number = await pool.run({op:'length',a:feature})
  await pool.release(feature)
  // @ts-expect-error Unsupported storage strategy.
  await pool.store('POINT EMPTY',{placement:'random'})
  const region = await pool.store('POINT (0 0)')
  const [area,hit,bytes] = await pool.batch([
    {op:'area',a:region},
    {op:'intersects',a:region,b:region},
    {op:'buffer',a:region,distance:2}
  ])
  const result: [number,boolean,Uint8Array] = [area,hit,bytes]
  const binary = await pool.store(bytes,{placement:'encoded'})
  await pool.release(binary)
  const wkt: string = await pool.run({op:'convert',a:bytes,format:'wkt'},{transfer:[bytes.buffer]})
  const jobs: GeometryTask[] = [{op:'isValid',a:region}]
  await pool.batch(jobs)
  // @ts-expect-error A binary operation needs its second geometry.
  await pool.run({op:'union',a:region})
  // @ts-expect-error A batch cannot transfer an input shared between workers.
  await pool.batch(jobs,{transfer:[]})
  // @ts-expect-error A handle is created by store().
  await pool.release({ref:1})
  await pool.release(region)
  pool.terminate()
  return {result,wkt}
}
