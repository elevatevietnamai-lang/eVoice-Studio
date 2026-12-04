import { describe, expect, it } from 'vitest';
import { allTracks, emptyProject, type EditorProject } from './project';
import { addText } from './timeline-ops';
import { projectDescriptor } from './agent/kit';
import { TEXT_SAFE_HEIGHT, TEXT_SAFE_WIDTH, estimateLineWidth, fitText, measureText, textScale } from './text-fit';
import { runTool, type AgentServices, type ToolContext } from './agent/tools';

const VERTICAL = { width: 1080, height: 1920 };
const title = (content: string, fontSize: number) => ({ content, fontSize, fontFamily: 'Inter Variable', fontWeight: 'bold' as const });

describe('fitText', () => {
  // The run that found this: a 9:16 ad whose agent titles ran off both edges.
  it.each([
    ['MORNING BEAN', 7.5],
    ['YOUR COFFEE SHOP', 7],
    ['Ready whenever you need a cup', 3.5],
  ])('keeps "%s" at size %s inside a vertical frame', (content, size) => {
    expect(measureText(title(content, size), VERTICAL, estimateLineWidth).width).toBeGreaterThan(1);
    const fitted = fitText(title(content, size), VERTICAL, 1, estimateLineWidth);
    expect(fitted.width).toBeLessThanOrEqual(TEXT_SAFE_WIDTH);
  });

  it('wraps at words before it shrinks', () => {
    const fitted = fitText(title('Ready whenever you need a cup', 3.5), VERTICAL, 1, estimateLineWidth);
    expect(fitted.fontSize).toBe(3.5);
    expect(fitted.lines).toBeGreaterThan(1);
    expect(fitted.content.replace(/\n/g, ' ')).toBe('Ready whenever you need a cup');
  });

  it('shrinks a word that is wider than the frame on its own', () => {
    const fitted = fitText(title('SUPERCALIFRAGILISTIC', 9), VERTICAL, 1, estimateLineWidth);
    expect(fitted.fontSize).toBeLessThan(9);
    expect(fitted.lines).toBe(1);
    expect(fitted.width).toBeLessThanOrEqual(TEXT_SAFE_WIDTH);
  });

  it('keeps a long wrapped title inside the frame height', () => {
    const wide = { width: 1920, height: 1080 };
    const long = 'One two three four five six seven eight nine ten eleven twelve thirteen fourteen';
    const fitted = fitText(title(long, 20), wide, 1, estimateLineWidth);
    expect(fitted.fontSize).toBeLessThan(20); // wrapping alone at 20 stacks past the frame
    expect(fitted.height).toBeLessThanOrEqual(TEXT_SAFE_HEIGHT);
    expect(fitted.width).toBeLessThanOrEqual(TEXT_SAFE_WIDTH);
  });

  it('keeps line breaks the text already has', () => {
    const fitted = fitText(title('SALE\nToday', 4), VERTICAL, 1, estimateLineWidth);
    expect(fitted.content).toBe('SALE\nToday');
  });

  it('leaves room for the largest scale the clip animates to', () => {
    const plain = fitText(title('MORNING BEAN', 5), VERTICAL, 1, estimateLineWidth);
    const zoomed = fitText(title('MORNING BEAN', 5), VERTICAL, 1.4, estimateLineWidth);
    expect(plain.width * 1.4).toBeGreaterThan(TEXT_SAFE_WIDTH);
    expect(zoomed.width * 1.4).toBeLessThanOrEqual(TEXT_SAFE_WIDTH);
  });

  it('reads the largest scale from the clip and its keyframes', () => {
    expect(textScale({ params: {} })).toBe(1);
    expect(textScale({ params: { 'transform.scaleX': 0.8 }, animations: { 'transform.scaleX': { keys: [{ value: 0.6 }, { value: 1.3 }] } } })).toBe(1.3);
  });
});

function editor(project: EditorProject) {
  const state = { project, revision: 0 };
  const ctx: ToolContext = {
    current: () => ({ project: state.project, revision: state.revision }),
    commit: (next) => {
      state.project = next;
      return ++state.revision;
    },
    services: {} as AgentServices,
  };
  return { state, ctx };
}

const texts = (project: EditorProject) => allTracks(project).flatMap((track) => track.elements.filter((element) => element.type === 'text'));

describe('agent text commands', () => {
  it('text.add fits a headline sized for a wide frame into a vertical one', async () => {
    const { ctx, state } = editor(emptyProject());
    const outcome = await runTool('text.add', { text: 'MORNING BEAN', start: 0, font_size: 7.5, expected_revision: 0 }, ctx);
    expect(outcome.ok).toBe(true);
    expect(outcome.result).toMatchObject({ note: expect.stringMatching(/fit the frame/) });
    const [clip] = texts(state.project);
    const block = measureText(title(String(clip.params.content), Number(clip.params.fontSize)), VERTICAL);
    expect(block.width).toBeLessThanOrEqual(TEXT_SAFE_WIDTH);
  });

  it('text.add leaves text that already fits alone', async () => {
    const { ctx, state } = editor(emptyProject());
    const outcome = await runTool('text.add', { text: 'SALE', start: 0, font_size: 5, expected_revision: 0 }, ctx);
    expect(outcome.result).not.toHaveProperty('note');
    expect(texts(state.project)[0].params).toMatchObject({ content: 'SALE', fontSize: 5 });
  });

  it('a scale keyframe that would push text off the frame refits it', async () => {
    const { ctx, state } = editor(emptyProject());
    await runTool('text.add', { text: 'MORNING BEAN', start: 0, font_size: 5, expected_revision: 0 }, ctx);
    const clipId = texts(state.project)[0].id;
    const before = texts(state.project)[0].params;
    expect(measureText(title(String(before.content), Number(before.fontSize)), VERTICAL).width * 1.5).toBeGreaterThan(TEXT_SAFE_WIDTH);
    await runTool('keyframe.set', { clip_id: clipId, property: 'scale', time: 0.5, value: 1.5, expected_revision: 1 }, ctx);
    const after = texts(state.project)[0];
    expect(measureText(title(String(after.params.content), Number(after.params.fontSize)), VERTICAL).width * 1.5).toBeLessThanOrEqual(TEXT_SAFE_WIDTH);
  });

  it('the descriptor reports where text really is, so a check can see overflow', () => {
    const { project } = addText(emptyProject(), 0, 'MORNING BEAN');
    const wide = projectDescriptor({ ...project });
    const [clip] = wide.clips;
    expect(clip.bbox![2]).toBeGreaterThan(0.85); // default size 7 is wider than the old fixed box
    expect(clip.bbox![0]).toBeCloseTo(0.5 - clip.bbox![2] / 2);
  });
});
