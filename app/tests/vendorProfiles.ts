// SHA-256 digests captured from two VKBDevCfg 0.94.52 saves per generation.
// See docs/FORMATS.md for the simulated input and edits.
export const vendorClassic = {
  name: 'Classic', size: 1024,
  before: '81f147c1492c7e49c9739ec00658dbe7c1906eaa577275ff7cfbdd8c9b8e9307',
  after: '0eabe0dd5ba51e24de45473cf3648c65ab1211350a5e940a2cb05ea8108d7603',
} as const;

export const vendorExtended = [
  {
    name: 'XT', size: 2048,
    before: '186a4f478506e0a33cd785551bdc0af2b48b4adfa496c306bcd83194a2b80640',
    after: '3e457a9151613de9f95208dba9e0dea2704482a34e6860b8766fc160241c2580',
  },
  {
    name: 'XT2', size: 4096,
    before: '178a54db9af02cba486e77e27726929657ccd0d4c5b6180f5e317204ff66bbd7',
    after: '00135719a42a8e7a2182cf0f16bc59db8a1df5524142e4b84264c1233b3f675e',
  },
] as const;
