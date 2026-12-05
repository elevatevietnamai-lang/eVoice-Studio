import { describe, expect, it, vi } from 'vitest';
import { emptyProject, projectSeconds, type EditorMedia, type EditorProject } from '../project';
import { addMedia } from '../timeline-ops';
import { record, undo, type History } from '../format';
import { isCurrent, runTool, toolSchemas, type AgentServices, type ToolContext } from './tools';
import { runTurn, type StepRequest, type StepReply } from './loop';

const media = (id: string, kind: EditorMedia['kind'], duration: number | null): EditorMedia => ({
  id,
  kind,
  name: id,
  url: `/audio/promo_media/${id}`,
  duration,
  width: 1080,
  height: 1920,
  has_audio: kind !== 'image',
});

function fakeServices(): AgentServices {
  return {
    transcribe: vi.fn(async () => [
      { start: 0, end: 4, text: 'hello um world', words: [
        { word: 'hello', start: 0.2, end: 0.6 },
        { word: 'um', start: 0.7, end: 1.0 },
        { word: 'world', start: 3.0, end: 3.5 },
      ] },
    ]),
    speak: vi.fn(async (text: string) => media(`tts-${text.length}.wav`, 'audio', 2)),
    voices: vi.fn(async () => [{ id: 'v1', name: 'Brand voice' }]),
    beats: vi.fn(async () => ({ period: 0.5, phase: 0.1 })),
    saveScene: vi.fn(async () => ({ id: 's1', problems: [] })),
    renderScene: vi.fn(async () => media('scene.webm', 'video', 3)),
    exportVideo: vi.fn(async () => ({ saved: true })),
  };
}

/** The editor's rules in small: a revision per change, and history recorded by the caller. */
function editor(project: EditorProject) {
  const state = { project, revision: 0 };
  const services = fakeServices();
  const ctx: ToolContext = {
    current: () => ({ project: state.project, revision: state.revision }),
    commit: (next) => {
      state.project = next;
      return ++state.revision;
    },
    services,
  };
  return { state, ctx, services };
}

const start = () => addMedia(addMedia(emptyProject(), media('a.mp4', 'video', 6)), media('song.mp3', 'audio', 30));

describe('runTool', () => {
  it('reads the project with its revision and every id', async () => {
    const { ctx } = editor(start());
    const outcome = await runTool('project.get', {}, ctx);
    expect(outcome.ok).toBe(true);
    expect(outcome.result).toMatchObject({ revision: 0, shape: 'vertical', media: [{ id: 'a.mp4' }, { id: 'song.mp3' }] });
  });

  it('refuses a write without the current revision', async () => {
    const { ctx, state } = editor(start());
    expect((await runTool('clip.add', { media_id: 'a.mp4' }, ctx)).error).toMatch(/expected_revision/);
    const stale = await runTool('clip.add', { media_id: 'a.mp4', expected_revision: 7 }, ctx);
    expect(stale).toMatchObject({ ok: false, error: expect.stringMatching(/^stale_revision/) });
    expect(state.revision).toBe(0);
  });

  it('dry runs describe the change and leave the project alone', async () => {
    const { ctx, state } = editor(start());
    const before = state.project;
    const dry = await runTool('clip_add', { media_id: 'a.mp4', expected_revision: 0, dry_run: true }, ctx);
    expect(dry).toMatchObject({ ok: true, dry_run: true, revision: 0, change: { added: [expect.any(String)], length_after: 6 } });
    expect(state.project).toBe(before);
    const real = await runTool('clip.add', { media_id: 'a.mp4', expected_revision: 0 }, ctx);
    expect(real.revision).toBe(1);
    expect(projectSeconds(state.project)).toBe(6);
  });

  it('a dry run never uses speech or rendering', async () => {
    const { ctx, services } = editor(start());
    await runTool('tts.speak', { text: 'Hi', expected_revision: 0, dry_run: true }, ctx);
    await runTool('scene.render', { scene_id: 's1', expected_revision: 0, dry_run: true }, ctx);
    expect(services.speak).not.toHaveBeenCalled();
    expect(services.renderScene).not.toHaveBeenCalled();
  });

  it('splits, trims, keyframes and transitions', async () => {
    const { ctx, state } = editor(start());
    const add = await runTool('clip.add', { media_id: 'a.mp4', expected_revision: 0 }, ctx);
    const clip = (add.result as { clip_id: string }).clip_id;
    const split = await runTool('clip.split', { clip_id: clip, time: 2, expected_revision: 1 }, ctx);
    const right = (split.result as { right_clip_id: string }).right_clip_id;
    await runTool('transition.set', { clip_id: clip, type: 'fade', duration: 0.5, expected_revision: 2 }, ctx);
    await runTool('keyframe.set', { clip_id: right, property: 'scale', time: 3, value: 1.2, expected_revision: 3 }, ctx);
    const trim = await runTool('clip.trim', { clip_id: right, edge: 'end', time: 4, expected_revision: 4 }, ctx);
    expect(trim.ok).toBe(true);
    expect(state.project.tracks.main.elements).toHaveLength(2);
    expect(state.project.tracks.main.elements[0].params['transition.type']).toBe('fade');
    expect(Object.keys(state.project.tracks.main.elements[1].animations ?? {})).toContain('transform.scaleX');
  });

  it('speaks with the local TTS and ducks the music under it', async () => {
    const { ctx, state, services } = editor(start());
    await runTool('clip.add', { media_id: 'song.mp3', expected_revision: 0 }, ctx);
    const music = state.project.tracks.audio[0].elements[0].id;
    const spoken = await runTool('tts.speak', { text: 'Big sale', voice_id: 'v1', expected_revision: 1 }, ctx);
    expect(services.speak).toHaveBeenCalledWith('Big sale', { voice: 'v1', language: undefined, speed: undefined });
    expect(spoken.ok).toBe(true);
    await runTool('audio.duck', { clip_id: music, expected_revision: 2 }, ctx);
    expect(state.project.tracks.audio.flatMap((track) => track.elements)).toHaveLength(2);
    expect(state.project.tracks.audio[0].elements[0].params.duck).toBe(true);
  });

  it('cuts fillers from per-word timings', async () => {
    const { ctx, state } = editor(start());
    const add = await runTool('clip.add', { media_id: 'a.mp4', expected_revision: 0 }, ctx);
    const cut = await runTool('speech.cut_fillers', { clip_id: (add.result as { clip_id: string }).clip_id, expected_revision: 1 }, ctx);
    expect(cut.ok).toBe(true);
    // "um" and the long pause go; what is left is under the clip's 6 s.
    expect(projectSeconds(state.project)).toBeLessThan(2);
  });

  it('takes a media id for the one clip that uses it', async () => {
    const { ctx, state } = editor(start());
    await runTool('clip.add', { media_id: 'a.mp4', expected_revision: 0 }, ctx);
    await runTool('clip.add', { media_id: 'a.mp4', expected_revision: 1 }, ctx);
    const twice = await runTool('clip.delete', { clip_id: 'a.mp4', expected_revision: 2 }, ctx);
    expect(twice.error).toMatch(/used by 2 clips/);
    await runTool('clip.delete', { clip_id: state.project.tracks.main.elements[0].id, expected_revision: 2 }, ctx);
    expect((await runTool('transition.set', { clip_id: 'a.mp4', type: 'fade', expected_revision: 3 }, ctx)).ok).toBe(true);
  });

  it('duplicates, deletes a side, ripple deletes and sets markers', async () => {
    const { ctx, state } = editor(start());
    const add = await runTool('clip.add', { media_id: 'a.mp4', expected_revision: 0 }, ctx);
    const clip = (add.result as { clip_id: string }).clip_id;
    const copy = await runTool('clip.duplicate', { clip_ids: [clip], time: 0, expected_revision: 1 }, ctx);
    expect((copy.result as { clip_ids: string[] }).clip_ids).toHaveLength(1);
    expect(state.project.tracks.main.elements).toHaveLength(2);
    const side = await runTool('clip.delete_side', { clip_ids: [clip], time: projectSeconds(state.project) - 1, side: 'right', expected_revision: 2 }, ctx);
    expect(side.ok).toBe(true);
    const ripple = await runTool('clip.ripple_delete', { clip_ids: [clip], expected_revision: 3 }, ctx);
    expect(ripple.ok).toBe(true);
    expect(state.project.tracks.main.elements).toHaveLength(1);
    const marker = await runTool('marker.add', { time: 1.5, expected_revision: 4 }, ctx);
    const id = (marker.result as { marker_id: string }).marker_id;
    const view = (await runTool('project.get', {}, ctx)).result as { markers: { id: string; time: number }[] };
    expect(view.markers).toEqual([{ id, time: 1.5 }]);
    expect((await runTool('marker.remove', { marker_id: id, expected_revision: 5 }, ctx)).ok).toBe(true);
    expect((await runTool('marker.remove', { marker_id: id, expected_revision: 6 }, ctx)).error).toMatch(/not_found/);
  });

  it('refuses unknown commands and bad arguments without throwing', async () => {
    const { ctx } = editor(start());
    expect((await runTool('rm.rf', {}, ctx)).error).toMatch(/unknown_command/);
    expect((await runTool('clip.delete', { clip_id: 'nope', expected_revision: 0 }, ctx)).error).toMatch(/not_found/);
    expect((await runTool('text.add', { start: 'soon', text: 'x', expected_revision: 0 }, ctx)).error).toMatch(/bad_args/);
  });

  it('refuses a slow edit when the user changed the project meanwhile', async () => {
    const { ctx, state, services } = editor(start());
    services.speak = vi.fn(async () => {
      state.revision += 1; // the user edited while the voice was generated
      return media('late.wav', 'audio', 1);
    });
    const outcome = await runTool('tts.speak', { text: 'Hi', expected_revision: 0 }, ctx);
    expect(outcome).toMatchObject({ ok: false, error: expect.stringMatching(/stale_revision/) });
  });

  it('describes every command as a function with OpenAI-safe names', () => {
    const schemas = toolSchemas();
    for (const schema of schemas) expect(schema.function.name).toMatch(/^[a-z][a-z0-9_]*$/);
    const write = schemas.find((schema) => schema.function.name === 'clip_delete')!;
    expect(write.function.parameters.required).toContain('expected_revision');
    const read = schemas.find((schema) => schema.function.name === 'project_get')!;
    expect(read.function.parameters.required).not.toContain('expected_revision');
  });
});

describe('runTurn', () => {
  it('runs the calls, sends their results back, and is one undo step', async () => {
    const original = start();
    const { ctx, state } = editor(original);
    let history: History<EditorProject> = { past: [], future: [] };
    // One undo step for the whole turn: history is recorded once, before it.
    history = record(history, state.project);
    const requests: StepRequest[] = [];
    const replies: StepReply[] = [
      { content: 'Reading the project', tool_calls: [{ id: 'c1', name: 'project_get', arguments: {} }] },
      {
        content: '',
        tool_calls: [
          { id: 'c2', name: 'clip_add', arguments: { media_id: 'a.mp4', expected_revision: 0 } },
          { id: 'c3', name: 'text_add', arguments: { text: 'SALE', start: 0, expected_revision: 1 } },
        ],
      },
      { content: 'Added the clip and a title.', tool_calls: [] },
    ];
    const step = vi.fn(async (request: StepRequest) => {
      requests.push(structuredClone(request));
      return replies.shift()!;
    });
    const events: string[] = [];
    const result = await runTurn({ request: 'Make an intro', providerId: 'groq', language: 'vi', ctx, step, onEvent: (event) => events.push(event.kind) });
    expect(result.final).toBe('Added the clip and a title.');
    expect(state.revision).toBe(2);
    expect(requests).toHaveLength(3);
    expect(requests[0].messages[0].content).toContain('<project>');
    expect(requests[0].language).toBe('vi');
    const last = requests[2].messages;
    expect(last.filter((message) => message.role === 'tool')).toHaveLength(3);
    expect(events).toEqual(['message', 'call', 'result', 'call', 'result', 'call', 'result', 'message']);
    const back = undo(history, state.project)!;
    expect(back.value).toBe(original);
  });

  it('takes several writes sent at once, but not over a user edit', async () => {
    const { ctx, state } = editor(start());
    const step = vi
      .fn()
      .mockResolvedValueOnce({
        content: '',
        tool_calls: [
          { id: 'a', name: 'clip_add', arguments: { media_id: 'a.mp4', expected_revision: 0 } },
          { id: 'b', name: 'text_add', arguments: { text: 'One', start: 0, expected_revision: 0 } },
        ],
      })
      .mockResolvedValueOnce({ content: 'done', tool_calls: [] });
    await runTurn({ request: 'go', providerId: 'p', language: 'en', ctx, step });
    expect(state.revision).toBe(2);
    expect(isCurrent(0, 2, new Set([1, 2]))).toBe(true);
    // Revision 2 was the user's: a write from before it is stale.
    expect(isCurrent(0, 2, new Set([1]))).toBe(false);
    expect(isCurrent(3, 2, new Set([1, 2, 3]))).toBe(false);
  });

  it('stops after the step limit', async () => {
    const { ctx } = editor(start());
    const step = vi.fn(async () => ({ content: '', tool_calls: [{ id: 'x', name: 'project_get', arguments: {} }] }));
    const result = await runTurn({ request: 'loop', providerId: 'p', language: 'en', ctx, step, maxSteps: 3 });
    expect(result.truncated).toBe(true);
    expect(step).toHaveBeenCalledTimes(3);
  });
});
