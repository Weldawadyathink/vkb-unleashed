import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cfgEncrypt } from '../src/core/block';
import { demoBlock } from '../src/core/mock';
import { logicalAxisBase, physicalAxisBase } from '../src/core/schema';

function leverProfile() {
  const b = demoBlock();
  b.set([0x9d, 0xa0, 0x0c, 255], 0);
  b.set([0x18, 0x21], 8);
  b[0x1e] = 9;
  b.set([0xb6, 2, 11, 30, 10, 0, 0, 0], logicalAxisBase(6));
  b.set([0x17, 7, 11, 30, 10, 0, 0, 0], logicalAxisBase(7));
  b.set([0, 0, 0, 128, 160, 161, 0, 4], physicalAxisBase(7));
  b.set([0x37, 3, 10, 0, 0, 0x2e, 8, 0], logicalAxisBase(8));
  b.set([0x37, 4, 10, 0, 0, 0xae, 8, 0], logicalAxisBase(9));
  return Buffer.from(cfgEncrypt(b));
}

const example = process.env.VKB_PROFILE_DIR && join(process.env.VKB_PROFILE_DIR, 'VKBsim Gunfighter MCG Ultimate Differential Braking.cfg');
export const brakeProfile = async () => example && existsSync(example) ? readFile(example) : leverProfile();
