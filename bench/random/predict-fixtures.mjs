// First eight expressions per family to enter the wider search on
// the three-halving baseline in the independent 90M seed block.
export const widerSamples={
  nested:[90300028,90300040,90300042,90300046,90300056,90300100,90300114,90300212],
  weave:[90400006,90400022,90400036,90400050,90400054,90400078,90400110,90400118]
}
export function widerFixtures(limits){
  return Object.entries(widerSamples).map(([name,seeds])=>
    [name,'tenths',seeds.length,seeds,name+'-wide',limits])
}
