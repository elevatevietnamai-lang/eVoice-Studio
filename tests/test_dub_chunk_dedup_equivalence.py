"""deduplicate_chunk_segments must stay byte-identical to the original
quadratic implementation while scaling linearly-ish with transcript length.

``_reference`` is a verbatim copy of the pre-index implementation; the
randomized corpus exercises speakers, overlaps, repeated chunk context,
missing timestamps and out-of-order stitched words.
"""

import random
import re
import time

from services.segmentation import _clean, deduplicate_chunk_segments


def _reference(segments):
    def token(word):
        return re.sub(r'[^\w]', '', str(word.get('text', word.get('word', ''))).casefold())

    def timed_words(segment):
        words = segment.get('words') or []
        return words if words and all(isinstance(w, dict) and isinstance(w.get('start'), (int, float))
                                     and isinstance(w.get('end'), (int, float)) for w in words) else []

    result = []
    for segment in segments:
        words = timed_words(segment)
        matches = []
        if words and segment.get("speaker_id"):
            prior_words = [w for previous in result
                           if previous.get('speaker_id') == segment.get('speaker_id')
                           for w in timed_words(previous)
                           if w['end'] >= words[0]['start'] - .35 and w['start'] <= words[-1]['end'] + .35]
            for index, word in enumerate(words):
                if token(word) and any(token(word) == token(prior)
                                      and abs((word['start'] + word['end']) / 2 - (prior['start'] + prior['end']) / 2) <= .35
                                      for prior in prior_words):
                    matches.append(index)
        if len(matches) >= 3 and len(matches) / (matches[-1] + 1) >= .6:
            cutoff = max((w['end'] for w in prior_words), default=0)
            remaining = [w for w in words[matches[-1] + 1:] if w['start'] >= cutoff - .05]
            if not remaining:
                continue
            text = _clean(' '.join(str(w.get('text', w.get('word', ''))) for w in remaining))
            segment = {**segment, 'start': remaining[0]['start'], 'end': remaining[-1]['end'],
                       'text': text, 'text_original': text, 'words': remaining}
        result.append(segment)

    def bounds(row):
        words = timed_words(row)
        if not words:
            return None
        if any(a['start'] > b['start'] for a, b in zip(words, words[1:])):
            inside = [w for w in words if row['start'] <= w['start'] <= w['end'] <= row['end']]
            if len(inside) < .6 * len(words):
                return None
            words = inside
        start, end = min(w['start'] for w in words), max(w['end'] for w in words)
        return (start, end) if end > start else None

    adjust = set()
    ordered = sorted(enumerate(result), key=lambda item: item[1]['start'])
    for position, (left_index, left) in enumerate(ordered):
        for right_index, right in ordered[position + 1:]:
            if right['start'] >= left['end']:
                break
            a, b = bounds(left), bounds(right)
            if a and b and (a[1] <= b[0] or b[1] <= a[0]):
                adjust.update((left_index, right_index))
    result = [{**row, 'start': bounds(row)[0], 'end': bounds(row)[1]}
              if index in adjust else row for index, row in enumerate(result)]
    return result


VOCAB = ['thank', 'you', 'very', 'much', 'Welcome,', 'everyone', 'so', 'the', 'a', '...', 'OK!', 'ok', '']


def _word(rng, start):
    duration = rng.choice([0.0, 0.1, 0.2, 0.3, 0.4, 0.8, -0.1, 2.5, 6.0])
    start = round(start, rng.choice([1, 2, 3]))
    word = {'start': start, 'end': round(start + duration, 3)}
    word['text' if rng.random() < .9 else 'word'] = rng.choice(VOCAB)
    roll = rng.random()
    if roll < .02:
        word['start'] = None
    elif roll < .03:
        del word['end']
    elif roll < .04:
        word['start'] = int(word['start'])
    elif roll < .045:
        word[rng.choice(['start', 'end'])] = float('nan')
    return word


def _corpus(rng, count):
    segments, clock = [], 0.0
    for index in range(count):
        speaker = rng.choice(['A', 'A', 'B', 'C', None, ''])
        if segments and rng.random() < .35:
            # Chunk stitching repeats earlier context, maybe jittered, maybe with a new tail.
            source = rng.choice(segments[-6:])
            words = [dict(w) for w in source.get('words') or []]
            jitter = rng.choice([0.0, 0.0, 0.05, 0.3, 0.5, 2.0])
            for w in words:
                if isinstance(w.get('start'), (int, float)):
                    w['start'] += jitter
                if isinstance(w.get('end'), (int, float)):
                    w['end'] += jitter
            tail_start = clock
            words += [_word(rng, tail_start + i * .3) for i in range(rng.randint(0, 4))]
            if rng.random() < .5:
                speaker = source.get('speaker_id')
        else:
            clock += rng.choice([-1.5, -0.3, 0.2, 0.5, 1.0, 3.0])
            words = [_word(rng, clock + i * .35) for i in range(rng.randint(0, 7))]
            clock += .35 * len(words)
        if words and rng.random() < .08:
            words.append(_word(rng, clock - rng.uniform(1, 5)))  # out-of-order stitched word
        starts = [w['start'] for w in words if isinstance(w.get('start'), (int, float))]
        ends = [w['end'] for w in words if isinstance(w.get('end'), (int, float))]
        start = min(starts) if starts else clock
        end = max(ends) if ends else start + 1
        if rng.random() < .15:
            end += rng.choice([0.5, 2.0, -0.2])  # stale camera-cut bounds
        segment = {'id': f's{index}', 'start': start, 'end': end, 'text': 'x', 'words': words}
        if rng.random() < .1:
            segment.pop('words')
        if speaker is not None or rng.random() < .5:
            segment['speaker_id'] = speaker
        segments.append(segment)
    return segments


def test_matches_reference_on_randomized_transcripts():
    for seed in range(400):
        rng = random.Random(seed)
        segments = _corpus(rng, rng.randint(0, 60))
        expected = _reference(segments)
        assert repr(deduplicate_chunk_segments(segments)) == repr(expected), seed


def test_long_prior_word_reaching_into_the_window_still_matches():
    # A stretched word that starts well before the window but ends inside it
    # is prior context; the start-time index must not skip it.
    long_word = {'text': 'pause', 'start': 0.0, 'end': 10.2}
    first = {'id': 'a', 'start': 0.0, 'end': 11.2, 'speaker_id': 'A', 'text': 'x',
             'words': [long_word] + [{'text': t, 'start': 10.0 + i * .4, 'end': 10.4 + i * .4}
                                     for i, t in enumerate(['thank', 'you', 'very'])]}
    second = {'id': 'b', 'start': 10.0, 'end': 12.0, 'speaker_id': 'A', 'text': 'y',
              'words': [{'text': t, 'start': 10.0 + i * .4, 'end': 10.4 + i * .4}
                        for i, t in enumerate(['thank', 'you', 'very', 'much', 'friends'])]}
    expected = _reference([first, second])
    assert repr(deduplicate_chunk_segments([first, second])) == repr(expected)
    assert expected[1]['text'] == 'much friends'


def test_randomized_corpus_exercises_dedup_and_bounds_repair():
    removed = repaired = 0
    for seed in range(400):
        rng = random.Random(seed)
        segments = _corpus(rng, rng.randint(0, 60))
        result = _reference(segments)
        by_id = {s['id']: s for s in segments}
        removed += len(segments) - len(result)
        repaired += sum(1 for row in result if row['start'] != by_id[row['id']]['start']
                        or row.get('text') != by_id[row['id']].get('text'))
    assert removed > 100 and repaired > 100


def _long_transcript(count):
    rng = random.Random(7)
    segments, clock = [], 0.0
    for index in range(count):
        words = [{'text': rng.choice(VOCAB[:10]), 'start': clock + i * .4, 'end': clock + i * .4 + .35}
                 for i in range(12)]
        clock += 5.0
        segments.append({'id': f's{index}', 'start': words[0]['start'], 'end': words[-1]['end'],
                         'text': 'x', 'words': words, 'speaker_id': f'S{index % 2}'})
        if index % 10 == 0:
            segments.append({**segments[-1], 'id': f'dup{index}'})
    return segments


def test_long_transcript_is_not_quadratic():
    segments = _long_transcript(2000)
    started = time.perf_counter()
    result = deduplicate_chunk_segments(segments)
    elapsed = time.perf_counter() - started
    assert len(result) == 2000
    # The quadratic version takes several seconds here; indexed it is ~0.1 s.
    assert elapsed < 1.5, elapsed
