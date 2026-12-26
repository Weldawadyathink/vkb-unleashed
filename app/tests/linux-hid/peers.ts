import { demoProfile } from '../../src/core/demoProfiles';
export { cfgEncrypt, withFixedCrc } from '../../src/core/block';
export { curveNumberAt, physicalAxisBase } from '../../src/core/schema';
import { MockStick } from '../../src/core/mock';

export function pair() {
  return {
    L: new MockStick({ ...demoProfile('left'), unitId: 9, model: 'left' }),
    R: new MockStick({ ...demoProfile('gladiator'), restartMs: 500 }),
  };
}
