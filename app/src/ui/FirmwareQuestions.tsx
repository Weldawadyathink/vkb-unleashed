import { firmwareGuides, mounts } from '../core/firmwareGuide';

export const emptyGuide = { family: -1, variant: -1, mount: -1 };

function GuideStep({ label, options, value, set, disabled }: {
  label: string; options: string[]; value: number; set: (v: number) => void; disabled?: boolean;
}) {
  return <label className="field"><span>{label}</span>
    <select disabled={disabled} value={value} onChange={e => set(Number(e.target.value))}>
      <option value={-1}>Choose…</option>
      {options.map((name, i) => <option key={name} value={i}>{name}</option>)}
    </select></label>;
}

export function FirmwareQuestions({ guide, changeGuide, disabled }: {
  guide: typeof emptyGuide; changeGuide: (guide: typeof emptyGuide) => void; disabled: boolean;
}) {
  const step = firmwareGuides[guide.family], variant = step?.options[guide.variant];
  return <>
    <GuideStep label="Device family" options={firmwareGuides.map(v => v.name)} disabled={disabled}
      value={guide.family} set={family => changeGuide({ ...emptyGuide, family })}/>
    {step && <GuideStep label={step.question} options={step.options.map(v => v.name)} disabled={disabled}
      value={guide.variant} set={variant => changeGuide({ ...guide, variant, mount: -1 })}/>}
    {variant && <>
      <p>{variant.note}</p>
      {guide.family === 0 && <GuideStep label="Grip connection" options={mounts} disabled={disabled}
        value={guide.mount} set={mount => changeGuide({ ...guide, mount })}/>}
    </>}
  </>;
}
