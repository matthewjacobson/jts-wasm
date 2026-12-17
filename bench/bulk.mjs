import {modulePath} from './profile.js'
const {init}=await import(modulePath)
import { bulkFixtures } from './oracle.mjs'
import { checkBulk } from './bulk-checks.js'
console.log('Bulk parity passed',checkBulk(await init(),bulkFixtures()))
