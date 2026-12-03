import { useEffect, useRef, useState } from 'react';
import { Reveal } from '@/components/motion';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { SaveIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { type Draft, type Mode } from './longform-session';
import { projectLibrary } from './project-library';
import { describeError } from '@/lib/api/client';

/**
 * Saves the open story or audiobook as a project (or a copy of it). Opening, renaming and
 * deleting saved projects happens on the Projects page, which lists every feature's projects.
 */
export function ProjectSave({
  mode,
  draft,
  disabled,
  onChange,
  onBusy,
}: {
  mode: Mode;
  draft: Draft;
  disabled: boolean;
  onChange: (value: Partial<Draft>) => void;
  onBusy: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const pending = useRef(false);
  const dirtyName = useRef(false);
  const [name, setName] = useState(draft.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const query = useQuery({
    queryKey: ['longform-projects'],
    queryFn: projectLibrary.list,
  });
  useEffect(() => {
    const saved = query.data?.find((p) => p.id === draft.projectId);
    if (saved && !dirtyName.current) setName(saved.name);
  }, [query.data, draft.projectId]);
  const locked = disabled || busy || !query.data;
  const save = async (copy: boolean) => {
    if (locked || pending.current) return;
    pending.current = true;
    setBusy(true);
    onBusy(true);
    setError(null);
    setSaved(false);
    try {
      const project = await projectLibrary.save(name, mode, draft, copy ? null : draft.projectId);
      onChange({ projectId: project.id });
      setSaved(true);
      await client.invalidateQueries({ queryKey: ['longform-projects'] });
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      pending.current = false;
      setBusy(false);
      onBusy(false);
    }
  };
  return (
    <section className="space-y-3">
      <label className="flex min-w-0 flex-col gap-1.5 text-label font-medium">
        {t('stories.projectName')}
        <Input
          value={name}
          disabled={locked}
          onChange={(e) => {
            dirtyName.current = true;
            setName(e.target.value);
            setSaved(false);
          }}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={locked || !name.trim()} onClick={() => void save(false)}>
          <SaveIcon />
          {t('common.save')}
        </Button>
        {draft.projectId && (
          <Button
            size="sm"
            variant="ghost"
            disabled={locked || !name.trim()}
            onClick={() => void save(true)}
          >
            {t('projectActions.save_copy')}
          </Button>
        )}
      </div>
      <Reveal>
        {saved && (
          <p role="status" className="text-xs text-muted-foreground">
            {t('app.toast_project_saved')}
          </p>
        )}
      </Reveal>
      <Reveal>
        {(error || query.isError) && (
          <div role="alert" className="text-xs text-destructive">
            {error || describeError(query.error)}
            <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        )}
      </Reveal>
    </section>
  );
}
