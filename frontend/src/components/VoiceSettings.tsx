import { useEffect, useRef, useState } from 'react';
import { Check, Settings2, Sparkles, Volume2 } from 'lucide-react';
import type { VoiceEngine, VoiceGender, useNarrator } from './narration';
import { ACCENTS, AI_VOICE_NAMES, DEVICE_SPEECH, NARRATION_RATES, VOICE_ACCENT, VOICE_LABELS } from './narration';

type Narrator = ReturnType<typeof useNarrator>;

const GENDERS: VoiceGender[] = ['female', 'male'];

interface Props {
  narrator: Narrator;
  previewText: string;
  /** While narration is running, changes apply to the current slide instead of a preview. */
  narrating: boolean;
}

export default function VoiceSettings({ narrator, previewText, narrating }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { settings, update, available, aiStatus, usingAi } = narrator;

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', onKey, true); };
  }, [open]);

  function choose(patch: { engine?: VoiceEngine; gender?: VoiceGender; rate?: number }) {
    update(patch);
  }

  const accent = VOICE_ACCENT[settings.gender];
  const accentLabel = ACCENTS.find((item) => item.id === accent)?.label ?? '';
  const missing = !usingAi && !available[accent]?.[settings.gender];

  return (
    <div className="voice-settings" ref={ref}>
      <button
        type="button"
        className="story-pill"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        title="Voice settings"
      >
        <Settings2 size={16} />
        <span className="hide-sm">{VOICE_LABELS[settings.gender]}</span>
      </button>

      {open && (
        <div className="voice-panel" role="dialog" aria-label="Narration voice">
          <div className="voice-group">
            <span className="voice-label">Engine</span>
            <div className="segmented segmented-sm">
              <button type="button" className={settings.engine === 'ai' ? 'active' : ''} aria-pressed={settings.engine === 'ai'} disabled={aiStatus === 'unavailable'} onClick={() => choose({ engine: 'ai' })}>
                <Sparkles size={13} /> AI voice
              </button>
              <button type="button" className={settings.engine === 'device' ? 'active' : ''} aria-pressed={settings.engine === 'device'} disabled={!DEVICE_SPEECH} onClick={() => choose({ engine: 'device' })}>
                Device voice
              </button>
            </div>
            {aiStatus === 'unavailable' && settings.engine === 'ai' && (
              <p className="voice-note">AI voices aren’t available right now, so your device’s voice is used instead.</p>
            )}
          </div>

          <div className="voice-group">
            <span className="voice-label">Narrator</span>
            <div className="voice-options">
              {GENDERS.map((gender) => {
                const deviceVoice = available[VOICE_ACCENT[gender]]?.[gender];
                const subtitle = usingAi
                  ? `${AI_VOICE_NAMES[gender]} · natural AI voice`
                  : deviceVoice ? deviceVoice.name.replace(/^Microsoft\s+/, '').replace(/\s*\(.*\)$/, '') : 'Closest voice on this device';
                return (
                  <button
                    type="button"
                    key={gender}
                    className={`voice-option ${settings.gender === gender ? 'active' : ''}`}
                    aria-pressed={settings.gender === gender}
                    onClick={() => choose({ gender })}
                  >
                    <span>{VOICE_LABELS[gender]}</span>
                    <small>{subtitle}</small>
                    {settings.gender === gender && <Check size={14} />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="voice-group">
            <span className="voice-label">Speed</span>
            <div className="segmented segmented-sm">
              {NARRATION_RATES.map((rate) => (
                <button type="button" key={rate} className={settings.rate === rate ? 'active' : ''} aria-pressed={settings.rate === rate} onClick={() => choose({ rate })}>
                  {rate}×
                </button>
              ))}
            </div>
          </div>

          {missing && (
            <p className="voice-note">
              This device has no {settings.gender} {accentLabel} voice, so the closest {settings.gender} voice is used. AI voices, or Chrome, Edge and Safari, sound more natural.
            </p>
          )}

          {!narrating && (
            <button type="button" className="button button-secondary button-sm button-block" onClick={() => narrator.speak(previewText)}>
              <Volume2 size={15} /> Preview voice
            </button>
          )}
          {narrator.voiceName && <p className="voice-current">Using {narrator.voiceName}</p>}
        </div>
      )}
    </div>
  );
}
