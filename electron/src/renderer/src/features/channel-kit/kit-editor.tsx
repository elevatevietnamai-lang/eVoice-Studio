import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { listProfiles } from '@/lib/api/profiles';
import {
  AssetField,
  ChoiceField,
  ColorField,
  ListEditor,
  NumberField,
  SwitchField,
  TextField,
  WordsField,
} from './kit-fields';
import { newItemId, type AssetInfo, type KitBody } from './kit-api';

export const KIT_SECTIONS = [
  'identity',
  'motion',
  'audio',
  'characters',
  'voice_tone',
  'audience',
  'products',
  'formats',
  'captions',
  'legal',
  'references',
  'memory',
] as const;
export type KitSection = (typeof KIT_SECTIONS)[number];

function Section({ id, children }: { id: KitSection; children: ReactNode }) {
  const { t } = useTranslation();
  // Identity starts open; nothing opens or closes a section from code afterwards.
  const defaultOpen = id === 'identity';
  return (
    <details open={defaultOpen} className="group rounded-(--card-radius) border border-border bg-card">
      <summary className="cursor-pointer list-none px-4 py-3 select-none">
        <span className="text-sm font-semibold">{t(`channelKit.section_${id}`)}</span>
        <span className="ml-2 text-xs text-muted-foreground">{t(`channelKit.section_${id}_hint`)}</span>
      </summary>
      <div className="grid gap-3 border-t border-border p-4 sm:grid-cols-2">{children}</div>
    </details>
  );
}

const opts = <T extends string>(values: readonly T[], label: (v: T) => string) =>
  values.map((value) => ({ value, label: label(value) }));

/** Every Kit section, editing a draft the page saves with PUT /kits/{id}. */
export function KitEditor({
  kit,
  assets,
  onChange,
  onUpload,
}: {
  kit: KitBody;
  assets: Record<string, AssetInfo>;
  onChange: (kit: KitBody) => void;
  onUpload: (file: File) => Promise<string | null>;
}) {
  const { t } = useTranslation();
  const profiles = useQuery({ queryKey: ['profiles'], queryFn: ({ signal }) => listProfiles({ signal }) });
  const voiceOptions = [
    { value: '', label: t('channelKit.no_voice') },
    ...(profiles.data ?? []).map((p) => ({ value: String(p.id), label: p.name })),
  ];
  const set = <K extends keyof KitBody>(key: K, value: KitBody[K]) => onChange({ ...kit, [key]: value });
  const patch = <K extends 'identity' | 'motion' | 'audio' | 'voice_tone' | 'captions' | 'legal'>(
    key: K,
    value: Partial<KitBody[K]>,
  ) => onChange({ ...kit, [key]: { ...kit[key], ...value } });
  const asset = (label: string, kind: Parameters<typeof AssetField>[0]['kind'], value: string | null,
    change: (v: string | null) => void) => (
    <AssetField label={label} kind={kind} value={value} assets={assets} onUpload={onUpload} onChange={change} />
  );
  const { identity, motion, audio, voice_tone: tone, captions, legal } = kit;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t('channelKit.name')} value={kit.name} maxLength={80}
          onChange={(v) => set('name', v)} />
        <TextField label={t('channelKit.description')} value={kit.description}
          onChange={(v) => set('description', v)} />
      </div>

      <Section id="identity">
        <ListEditor
          items={identity.logos}
          onChange={(logos) => patch('identity', { logos })}
          addLabel={t('channelKit.add_logo')}
          max={20}
          make={() => ({ id: newItemId(), variant: 'primary' as const, asset: null, clear_space: 0.25, min_width: 0, note: '' })}
          render={(logo, update) => (
            <>
              {asset(t('channelKit.logo_file'), 'image', logo.asset, (a) => update({ asset: a }))}
              <ChoiceField label={t('channelKit.logo_variant')} value={logo.variant}
                options={opts(['primary', 'light', 'dark', 'icon', 'mono', 'wordmark'] as const,
                  (v) => t(`channelKit.variant_${v}`))}
                onChange={(variant) => update({ variant })} />
              <NumberField label={t('channelKit.clear_space')} value={logo.clear_space} min={0} max={2}
                step={0.05} onChange={(clear_space) => update({ clear_space })} />
              <TextField label={t('channelKit.note')} value={logo.note} onChange={(note) => update({ note })} />
            </>
          )}
        />
        <ListEditor
          items={identity.palette}
          onChange={(palette) => patch('identity', { palette })}
          addLabel={t('channelKit.add_color')}
          max={24}
          make={() => ({ name: '', hex: '#000000', role: 'primary' as const, usage: 0 })}
          render={(swatch, update) => (
            <>
              <ColorField label={t('channelKit.color')} value={swatch.hex} onChange={(hex) => update({ hex })} />
              <TextField label={t('channelKit.color_name')} value={swatch.name} maxLength={60}
                onChange={(name) => update({ name })} />
              <ChoiceField label={t('channelKit.role')} value={swatch.role}
                options={opts(['primary', 'secondary', 'accent', 'background', 'text', 'other'] as const,
                  (v) => t(`channelKit.color_role_${v}`))}
                onChange={(role) => update({ role })} />
            </>
          )}
        />
        <ListEditor
          items={identity.fonts}
          onChange={(fonts) => patch('identity', { fonts })}
          addLabel={t('channelKit.add_font')}
          max={12}
          make={() => ({ family: '', role: 'body' as const, asset: null, weights: [] })}
          render={(font, update) => (
            <>
              <TextField label={t('channelKit.font_family')} value={font.family} maxLength={80}
                onChange={(family) => update({ family })} />
              <ChoiceField label={t('channelKit.role')} value={font.role}
                options={opts(['heading', 'body', 'caption', 'other'] as const, (v) => t(`channelKit.font_role_${v}`))}
                onChange={(role) => update({ role })} />
              {asset(t('channelKit.font_file'), 'font', font.asset, (a) => update({ asset: a }))}
            </>
          )}
        />
        <TextField label={t('channelKit.image_style')} value={identity.image_style} multiline
          onChange={(image_style) => patch('identity', { image_style })} />
        <SwitchField label={t('channelKit.allow_neutrals')} checked={identity.allow_neutrals}
          onChange={(allow_neutrals) => patch('identity', { allow_neutrals })} />
      </Section>

      <Section id="motion">
        <WordsField label={t('channelKit.easing')} value={motion.easing} wide={false}
          onChange={(easing) => patch('motion', { easing })} />
        <WordsField label={t('channelKit.transitions_allowed')} value={motion.transitions_allowed} wide={false}
          onChange={(transitions_allowed) => patch('motion', { transitions_allowed })} />
        <ChoiceField label={t('channelKit.speed')} value={motion.speed}
          options={opts(['', 'slow', 'medium', 'fast'] as const, (v) => t(`channelKit.speed_${v || 'any'}`))}
          onChange={(speed) => patch('motion', { speed })} />
        <TextField label={t('channelKit.text_in')} value={motion.text_in} maxLength={60}
          onChange={(text_in) => patch('motion', { text_in })} />
        {asset(t('channelKit.intro'), 'video', motion.intro_asset, (intro_asset) => patch('motion', { intro_asset }))}
        {asset(t('channelKit.outro'), 'video', motion.outro_asset, (outro_asset) => patch('motion', { outro_asset }))}
      </Section>

      <Section id="audio">
        <ChoiceField label={t('channelKit.brand_voice')} value={audio.brand_voice_id} options={voiceOptions}
          onChange={(brand_voice_id) => patch('audio', { brand_voice_id })} />
        <NumberField label={t('channelKit.speech_rate')} value={audio.speech_rate} min={0.5} max={2} step={0.05}
          onChange={(speech_rate) => patch('audio', { speech_rate })} />
        {asset(t('channelKit.jingle'), 'audio', audio.jingle, (jingle) => patch('audio', { jingle }))}
        {asset(t('channelKit.logo_sound'), 'audio', audio.logo_sound, (logo_sound) => patch('audio', { logo_sound }))}
        <ListEditor
          items={audio.music}
          onChange={(music) => patch('audio', { music })}
          addLabel={t('channelKit.add_music')}
          make={() => ({ name: '', asset: null })}
          render={(item, update) => (
            <>
              <TextField label={t('channelKit.name')} value={item.name} maxLength={80}
                onChange={(name) => update({ name })} />
              {asset(t('channelKit.file'), 'audio', item.asset, (a) => update({ asset: a }))}
            </>
          )}
        />
        <ListEditor
          items={audio.sfx}
          onChange={(sfx) => patch('audio', { sfx })}
          addLabel={t('channelKit.add_sfx')}
          make={() => ({ name: '', asset: null })}
          render={(item, update) => (
            <>
              <TextField label={t('channelKit.name')} value={item.name} maxLength={80}
                onChange={(name) => update({ name })} />
              {asset(t('channelKit.file'), 'audio', item.asset, (a) => update({ asset: a }))}
            </>
          )}
        />
      </Section>

      <Section id="characters">
        <ListEditor
          items={kit.characters}
          onChange={(characters) => set('characters', characters)}
          addLabel={t('channelKit.add_character')}
          max={20}
          make={() => ({
            id: newItemId(),
            name: t('channelKit.new_character'),
            personality: '',
            catchphrases: [],
            voice_id: '',
            appearance: '',
            references: [],
            animation: { kind: '' as const, asset: null },
          })}
          render={(c, update) => (
            <>
              <TextField label={t('channelKit.name')} value={c.name} maxLength={80} onChange={(name) => update({ name })} />
              <ChoiceField label={t('channelKit.character_voice')} value={c.voice_id} options={voiceOptions}
                onChange={(voice_id) => update({ voice_id })} />
              <TextField label={t('channelKit.personality')} value={c.personality} multiline
                onChange={(personality) => update({ personality })} />
              <TextField label={t('channelKit.appearance')} value={c.appearance} multiline
                onChange={(appearance) => update({ appearance })} />
              <WordsField label={t('channelKit.catchphrases')} value={c.catchphrases}
                onChange={(catchphrases) => update({ catchphrases })} />
              <ListEditor
                items={c.references}
                onChange={(references) => update({ references })}
                addLabel={t('channelKit.add_pose')}
                max={24}
                make={() => ({ pose: '', asset: null })}
                render={(pose, updatePose) => (
                  <>
                    <TextField label={t('channelKit.pose')} value={pose.pose} maxLength={60}
                      onChange={(p) => updatePose({ pose: p })} />
                    {asset(t('channelKit.reference_image'), 'image', pose.asset, (a) => updatePose({ asset: a }))}
                  </>
                )}
              />
              <ChoiceField label={t('channelKit.animation')} value={c.animation.kind}
                options={[
                  { value: '', label: t('channelKit.animation_none') },
                  { value: 'lottie', label: 'Lottie' },
                  { value: 'rive', label: 'Rive' },
                ]}
                onChange={(kind) => update({ animation: { kind, asset: null } })} />
              {c.animation.kind &&
                asset(t('channelKit.file'), c.animation.kind, c.animation.asset,
                  (a) => update({ animation: { ...c.animation, asset: a } }))}
            </>
          )}
        />
      </Section>

      <Section id="voice_tone">
        <TextField label={t('channelKit.tone')} value={tone.tone} onChange={(v) => patch('voice_tone', { tone: v })} />
        <TextField label={t('channelKit.address')} value={tone.address} maxLength={120}
          onChange={(address) => patch('voice_tone', { address })} />
        <WordsField label={t('channelKit.ctas')} value={tone.ctas} wide={false}
          onChange={(ctas) => patch('voice_tone', { ctas })} />
        <WordsField label={t('channelKit.hashtags')} value={tone.hashtags} wide={false}
          onChange={(hashtags) => patch('voice_tone', { hashtags })} />
        <WordsField label={t('channelKit.preferred_words')} value={tone.preferred_words} wide={false}
          onChange={(preferred_words) => patch('voice_tone', { preferred_words })} />
        <WordsField label={t('channelKit.banned_words')} value={tone.banned_words} wide={false}
          onChange={(banned_words) => patch('voice_tone', { banned_words })} />
        <TextField label={t('channelKit.sign_off')} value={tone.sign_off} maxLength={200}
          onChange={(sign_off) => patch('voice_tone', { sign_off })} />
      </Section>

      <Section id="audience">
        <ListEditor
          items={kit.audience}
          onChange={(audience) => set('audience', audience)}
          addLabel={t('channelKit.add_persona')}
          max={12}
          make={() => ({ name: '', description: '', pains: [], benefits: [] })}
          render={(p, update) => (
            <>
              <TextField label={t('channelKit.name')} value={p.name} maxLength={80} onChange={(name) => update({ name })} />
              <TextField label={t('channelKit.description')} value={p.description}
                onChange={(description) => update({ description })} />
              <WordsField label={t('channelKit.pains')} value={p.pains} wide={false} onChange={(pains) => update({ pains })} />
              <WordsField label={t('channelKit.benefits')} value={p.benefits} wide={false}
                onChange={(benefits) => update({ benefits })} />
            </>
          )}
        />
      </Section>

      <Section id="products">
        <ListEditor
          items={kit.products}
          onChange={(products) => set('products', products)}
          addLabel={t('channelKit.add_product')}
          make={() => ({ id: newItemId(), name: t('channelKit.new_product'), price: '', usps: [], proofs: [], images: [] })}
          render={(p, update) => (
            <>
              <TextField label={t('channelKit.name')} value={p.name} maxLength={120} onChange={(name) => update({ name })} />
              <TextField label={t('channelKit.price')} value={p.price} maxLength={40} onChange={(price) => update({ price })} />
              <WordsField label={t('channelKit.usps')} value={p.usps} wide={false} onChange={(usps) => update({ usps })} />
              <WordsField label={t('channelKit.proofs')} value={p.proofs} wide={false} onChange={(proofs) => update({ proofs })} />
              {asset(t('channelKit.product_image'), 'image', p.images[0] ?? null,
                (a) => update({ images: a ? [a, ...p.images.slice(1)] : p.images.slice(1) }))}
            </>
          )}
        />
      </Section>

      <Section id="formats">
        <ListEditor
          items={kit.formats}
          onChange={(formats) => set('formats', formats)}
          addLabel={t('channelKit.add_format')}
          max={20}
          make={() => ({
            id: newItemId(),
            name: '',
            series: '',
            platform: 'tiktok' as const,
            aspect: '9:16' as const,
            duration_min: 15,
            duration_max: 60,
            structure: [],
            safe_zone: null,
          })}
          render={(f, update) => (
            <>
              <TextField label={t('channelKit.name')} value={f.name} maxLength={80} onChange={(name) => update({ name })} />
              <TextField label={t('channelKit.series')} value={f.series} maxLength={80} onChange={(series) => update({ series })} />
              <ChoiceField label={t('channelKit.platform')} value={f.platform}
                options={opts(['tiktok', 'reels', 'shorts', 'youtube', 'facebook', 'other'] as const,
                  (v) => (v === 'other' ? t('channelKit.platform_other') : PLATFORM_NAMES[v]))}
                onChange={(platform) => update({ platform })} />
              <ChoiceField label={t('channelKit.aspect')} value={f.aspect}
                options={opts(['9:16', '1:1', '16:9', '4:5', '4:3'] as const, (v) => v)}
                onChange={(aspect) => update({ aspect })} />
              <NumberField label={t('channelKit.duration_min')} value={f.duration_min} min={0} max={7200}
                onChange={(duration_min) => update({ duration_min })} />
              <NumberField label={t('channelKit.duration_max')} value={f.duration_max} min={0} max={7200}
                onChange={(duration_max) => update({ duration_max })} />
              <WordsField label={t('channelKit.structure')}
                value={f.structure.map((b) => (b.seconds ? `${b.name} | ${b.seconds}` : b.name))}
                onChange={(lines) =>
                  update({
                    structure: lines.slice(0, 20).map((line) => {
                      const [name, seconds] = line.split('|').map((s) => s.trim());
                      return { name: (name ?? '').slice(0, 60), seconds: Math.max(0, Number(seconds) || 0) };
                    }),
                  })
                } />
            </>
          )}
        />
      </Section>

      <Section id="captions">
        <TextField label={t('channelKit.font_family')} value={captions.font} maxLength={80}
          onChange={(font) => patch('captions', { font })} />
        <ChoiceField label={t('channelKit.position')} value={captions.position}
          options={opts(['', 'bottom', 'middle', 'top'] as const, (v) => t(`channelKit.position_${v || 'any'}`))}
          onChange={(position) => patch('captions', { position })} />
        <ColorField label={t('channelKit.color')} value={captions.color} onChange={(color) => patch('captions', { color })} />
        <ColorField label={t('channelKit.highlight_color')} value={captions.highlight_color}
          onChange={(highlight_color) => patch('captions', { highlight_color })} />
        <SwitchField label={t('channelKit.karaoke')} checked={captions.karaoke}
          onChange={(karaoke) => patch('captions', { karaoke })} />
        <SwitchField label={t('channelKit.bilingual')} checked={captions.bilingual}
          onChange={(bilingual) => patch('captions', { bilingual })} />
      </Section>

      <Section id="legal">
        <TextField label={t('channelKit.disclaimer')} value={legal.disclaimer} multiline
          onChange={(disclaimer) => patch('legal', { disclaimer })} />
        {asset(t('channelKit.watermark'), 'image', legal.watermark_asset,
          (watermark_asset) => patch('legal', { watermark_asset }))}
        <SwitchField label={t('channelKit.ai_label')} checked={legal.ai_label}
          onChange={(ai_label) => patch('legal', { ai_label })} />
        <TextField label={t('channelKit.ai_label_text')} value={legal.ai_label_text} maxLength={120}
          onChange={(ai_label_text) => patch('legal', { ai_label_text })} />
      </Section>

      <Section id="references">
        <ListEditor
          items={kit.references}
          onChange={(references) => set('references', references)}
          addLabel={t('channelKit.add_reference')}
          max={12}
          make={() => ({ name: '', asset: null, notes: '' })}
          render={(r, update) => (
            <>
              <TextField label={t('channelKit.name')} value={r.name} maxLength={120} onChange={(name) => update({ name })} />
              {asset(t('channelKit.file'), 'video', r.asset, (a) => update({ asset: a }))}
              <TextField label={t('channelKit.note')} value={r.notes} multiline onChange={(notes) => update({ notes })} />
            </>
          )}
        />
      </Section>

      <Section id="memory">
        <ListEditor
          items={kit.memory}
          onChange={(memory) => set('memory', memory)}
          addLabel={t('channelKit.add_episode')}
          max={500}
          make={() => ({ date: new Date().toISOString().slice(0, 10), title: '', topic: '', hook: '', cta: '' })}
          render={(e, update) => (
            <>
              <TextField label={t('channelKit.episode_title')} value={e.title} maxLength={200}
                onChange={(title) => update({ title })} />
              <TextField label={t('channelKit.episode_date')} value={e.date} maxLength={32} onChange={(date) => update({ date })} />
              <TextField label={t('channelKit.topic')} value={e.topic} maxLength={300} onChange={(topic) => update({ topic })} />
              <TextField label={t('channelKit.hook')} value={e.hook} maxLength={300} onChange={(hook) => update({ hook })} />
              <TextField label={t('channelKit.cta')} value={e.cta} maxLength={200} onChange={(cta) => update({ cta })} />
            </>
          )}
        />
      </Section>
    </div>
  );
}

/** Platform brand names are not translated. */
const PLATFORM_NAMES = {
  tiktok: 'TikTok',
  reels: 'Instagram Reels',
  shorts: 'YouTube Shorts',
  youtube: 'YouTube',
  facebook: 'Facebook',
} as const;
