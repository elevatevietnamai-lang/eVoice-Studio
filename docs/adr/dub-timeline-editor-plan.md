# Kế hoạch — Timeline lồng tiếng kiểu CapCut và phát hiện "sub nhảy"

**Ngày:** 2026-12-02
**Trạng thái:** P1a đã triển khai (2026-12-02); P1b đã triển khai (2026-12-03); P2, P3, P4 và P5 đã triển khai (2026-12-04).

> **Ghi chú P2:** khung nằm ở `features/dub/timeline/` (`timeline-workspace.tsx`, `timeline-ruler.tsx`, `track-subtitles.tsx`, `track-source-audio.tsx`). `dub-timeline.tsx` chỉ còn re-export `DubTimeline`. Store `timeline-view.ts` giữ `pxPerSec` (`null` = vừa khung) và `hiddenTracks`; vị trí cuộn do DOM giữ. Canvas giọng gốc bằng bề rộng khung nhìn và chỉ vẽ cửa sổ đang thấy. Khi kéo, chỉ đoạn đang kéo và hai đoạn kề được lint lại. Chưa có toolbar tách/thêm đoạn, phím Space/J/K/L (để P3).

> **Ghi chú P3:** `addDubSegmentAt`, `splitDubSegmentAtTime` (chia chữ tại ranh giới từ gần nhất theo tỉ lệ thời gian; chữ không dấu cách chia theo ký tự; một từ thì nằm nguyên bên trái), `setDubSegmentsLocked` trong `dub-session.ts`. `moveResizeDubSegment(..., { keepSpeed })` cho chế độ "đổi khe". `resizeMode` nằm trong store `timelineView`. Đoạn khóa cũng được `shiftScaleDubSegments` bỏ qua. Space/K cần `paused` từ player, nên `publishPlaybackClock` nhận thêm `paused` và có `requestPlaybackToggle`/`requestPlaybackPause`. J lùi 5 giây thay vì phát ngược (thẻ media không phát ngược ổn định). Undo/redo dùng phím Ctrl/⌘+Z sẵn có của trang Lồng tiếng.

> **Ghi chú P4:** logic thuần ở `backend/services/timeline_media.py` (peaks, kế hoạch filmstrip, lệnh ffmpeg); route ở `dub_export.py`. Peaks cache theo `mtime_ns`+kích thước file (thay cho fingerprint đoạn), một file cache cho mỗi ngôn ngữ. Sprite tối đa 240 khung, 20 khung một hàng; dựng lại khi video mới hơn. Track lồng tiếng lấy ngôn ngữ đang xem trước (bản gốc thì lấy ngôn ngữ đầu tiên), refetch theo `fingerprintRevision`. Gain/mute nhạc nền nằm trong store `bgm-mix.ts`, dùng chung với `BgmPanel`; mute = xuất với `music_gain=0`. Chưa lưu gain vào `job_data`; giá trị chỉ sống trong phiên làm việc, như thanh âm lượng cũ. Clip nhạc nền chưa kéo dời được.

> **Ghi chú P5:** nhóm chọn là state cục bộ của workspace, không vào undo. Kéo khung bằng Shift + kéo trên chỗ trống, vì kéo thường đã dùng để vẽ câu mới (P3). Ctrl/⌘ + bấm, Shift + bấm và Shift + ←/→ cũng dùng được. Bấm kèm phím bổ trợ chỉ đổi nhóm, không đổi câu đang chọn. Dời nhóm xoá `agent_generated_lang*` giống như dời một câu. Kéo nhóm đi qua `groupMoveBounds` (dừng ở câu không dời; Alt cho chồng lên) rồi `moveDubSegmentsBy`, một bước undo. Câu đã khoá đứng yên. Delete, khoá và mở khoá áp cho cả nhóm. Không làm ripple delete (tuỳ chọn): xoá rồi dồn các câu sau sẽ lệch khỏi lời thoại gốc. Khi cần, chọn nhóm các câu sau và kéo là đủ.

> **Ghi chú P1b:** `backend/services/timing_lint.py` dùng chung fixture `tests/fixtures/timing_lint/cases.json` với `lintSegments`. `/dub/import-srt` trả `stats.timing_issues` (hiện trong dòng tóm tắt import). `/dub/use-downloaded-captions` trả `timing`, chưa có thông báo riêng trên UI vì timeline đã tô viền. Chưa gắn vào luồng phiên âm (SSE): đoạn từ ASR đã qua bước gộp/tách, và timeline báo ngay khi đoạn hiện lên.

> **Ghi chú P1a (khác bản đề xuất):**
> - Phát hiện lệch/trôi dùng tìm kiếm lưới (offset ±8 s × tỉ lệ fps phổ biến), rồi fit Theil–Sen. Không ghép cặp trong cửa sổ cố định, vì cách đó bỏ sót lệch lớn hơn cửa sổ.
> - Ngưỡng dùng chung là `backend/services/timing_rules.py`. `tests/test_timing_rules_parity.py` thay cho endpoint `/dub/timing-rules`.
> - Chưa làm `gap_jump` / `no_speech`: onset chỉ có ở chỗ bắt đầu nói sau khoảng lặng, nên báo sai nhiều.
> - Chưa làm nút "Dùng thời gian đo được" cho `qc_offset`: hiện chỉ báo.
> - Lỗi timing hiện trên timeline (viền, tooltip, nút "lỗi tiếp theo"), chưa có bộ lọc trong danh sách đoạn ở `dub-page.tsx`. Phần đó làm sau khi các nhánh UI song song merge.
**Phạm vi:** route Lồng tiếng (`electron/src/renderer/src/features/dub/`), backend dub (`backend/api/routers/dub_*.py`, `backend/services/`)

---

## TL;DR

- **"Sub nhảy" mới được phát hiện một phần.** Pipeline *ngăn* lỗi khi tạo đoạn (gộp đoạn ngắn, tách đoạn dài, khử chồng lấn khi import, snap onset). Timeline chỉ *báo* đúng một loại lỗi: chồng lấn. Chưa có kiểm tra timing tự động sau khi sửa hoặc import (đoạn quá ngắn/dài, tốc độ đọc CPS, khoảng trống bất thường, lệch cố định hay trôi dần so với giọng nói). QC lần hai (`/dub/qc`) chỉ chấm lệch **chữ**, có đo `qc_measured_start/end` nhưng không ai dùng số đo đó để báo lệch **thời gian**.
- **Timeline chỉnh sửa đã có nền khá đầy đủ**: kéo, resize, snap (onset, mép đoạn kề, playhead, lưới giây), zoom 1–16×, phím tắt nudge, xóa, chèn, tách, gộp, undo/redo 50 bước. Thiếu phần "workspace": nhiều track (video filmstrip, audio lồng tiếng, nhạc nền), playhead kéo được, thước thời gian, thêm đoạn bằng kéo trên track, ảo hóa cho job 1000+ đoạn.
- **Không cần alembic** cho dữ liệu đoạn: segment nằm trong blob JSON `dub_history.job_data` (`backend/core/db.py:81`) và state client. Trường mới là tùy chọn, job cũ đọc ra giá trị mặc định.
- Thứ tự: **P1 kiểm tra timing (lint)** → **P2 workspace đa track** → **P3 thao tác nâng cao** → **P4 hoàn thiện**.

---

## 1. Hiện trạng phát hiện "sub nhảy"

### 1.1 Đã có

| Lớp | Vị trí | Làm gì | Giới hạn |
|---|---|---|---|
| Tạo đoạn từ ASR | `backend/services/segmentation.py:21-33` (ngưỡng), `:357` `_merge_short`, `:585` `segment_transcript` | Gộp đoạn < `MIN_DUR` 1.5 s, < 12 ký tự hoặc < 3 từ; tách đoạn > `MAX_DUR` 9 s hoặc > 140 ký tự; không gộp qua ranh giới người nói | Chỉ chạy lúc phiên âm. Sau khi người dùng sửa thì không chạy lại tự động |
| Snap onset | `backend/services/onset_align.py:228` `snap_segment_starts`, gọi ở `backend/api/routers/dub_core.py:1791` và `:2599` | Dời `start` tới chỗ bắt đầu nói thật (chống Whisper kéo start về 0) | Chỉ dời **tới**, chỉ sửa `start`, chỉ chạy trên track vocals đã tách (Demucs). Không sửa `end`, không báo cho người dùng |
| Import `.srt` / dán phụ đề | `backend/services/srt_parser.py:186` (khử chồng lấn) | Đoạn sau chồng đoạn trước thì bị đẩy lùi hoặc bỏ; trả `dropped_overlaps`, `skipped_cues` | Chỉ trả số đếm, không đánh dấu đoạn nào bị đổi |
| Phụ đề tải về (YouTube) | `backend/api/routers/dub_core.py:470` (`_prepare_downloaded_caption_segments`) | Cắt cue chồng lấn, bỏ cue roll-up lặp, rồi `clean_up_segments` | Như trên |
| Dọn đoạn thủ công | `POST /dub/cleanup-segments` (`dub_core.py:538`) → `segmentation.py:471` `clean_up_segments` | Chạy lại merge/stitch theo yêu cầu, có undo | Người dùng phải tự bấm, không có gợi ý khi nào nên bấm |
| Cảnh báo chồng lấn | `electron/src/shared/utils/timeline.js:285` `detectOverlaps`; hiển thị ở `features/dub/dub-timeline.tsx:406` (viền đỏ) và `:475` (thông báo `segmentEditing.overlap`) | Đánh dấu đoạn chồng đoạn kề, theo thời gian thực khi kéo | Chỉ chồng lấn. Không báo ngắn/dài/CPS/khoảng trống |
| Chặn khi kéo | `timeline.js:214` `clampSegmentEdit` | Không cho chồng (Alt cho phép tối đa 0.2 s), không ngắn hơn `MIN_SEG_DUR` 0.3 s | Chặn, không giải thích |
| Kế hoạch độ dài | `backend/services/duration_planner.py` (`classify_segments`), gắn vào segment qua `dub_translate.py:1060` → `segment.plan.status` `fits/tight/impossible` | Ước lượng câu dịch có vừa khe thời gian không | Đo **câu dịch so với khe**, không đo **khe so với giọng gốc** |
| QC lần hai | `POST /dub/qc/{job_id}` (`dub_export.py:1694`) → `dub_qc.py:108` `score_dub`; badge `dub.verify` ở `dub-page.tsx:2658` | Nhận dạng lại audio lồng tiếng, chấm WER, gắn `qc_flagged`, lưu `qc_measured_start/end` | Thủ công; chỉ cờ lệch chữ; số đo thời gian không được so với `start/end` |

### 1.2 Còn thiếu

1. **Kiểm tra timing tự động sau mỗi lần sửa, import hoặc phiên âm.** Chưa có đánh giá nào chạy trên toàn bộ danh sách đoạn để báo:
   - đoạn quá ngắn (dưới ngưỡng đọc được) hoặc quá dài;
   - tốc độ đọc (CPS) vượt ngưỡng;
   - khoảng trống bất thường giữa hai đoạn, hoặc đoạn đặt ở chỗ không có giọng nói;
   - **lệch cố định** (cả file trễ hoặc sớm N giây) hoặc **trôi dần** (SRT làm cho tốc độ khung hình khác, ví dụ 23.976 so với 25 fps). Đây là kiểu "sub nhảy" hay gặp nhất khi import SRT bên ngoài, và hiện chưa có gì bắt được.
2. **Biến số đo QC thành cờ timing.** `qc_measured_start/end` đã có nhưng không so với `start/end`.
3. **Badge theo từng đoạn và bộ lọc "chỉ đoạn có vấn đề"** trên danh sách và timeline.
4. **Ngưỡng không thống nhất:** `MIN_SEG_DUR` 0.3 s (`timeline.js:13`, `onset_align.py`), `MIN_DURATION_S` 1.2 s (`subtitle_segmenter.py:38`), `MIN_DUR` 1.5 s (`segmentation.py:21`). Cần một nguồn duy nhất.
5. **Mã chết:** `subtitle_segmenter.segment_for_subtitles` (luật CPS 17 kiểu Netflix) không còn ai gọi. Comment ở `dub_core.py:2623` nói "áp ở lúc xuất SRT", nhưng route `/dub/srt` (`dub_export.py:2025`) không gọi nó. Kế hoạch dùng lại các hằng số này cho lint, không bật lại bộ tách (bộ tách đó từng tách tới mức từng từ).

---

## 2. Hiện trạng timeline (không làm lại)

| Có rồi | Vị trí |
|---|---|
| Component timeline 1 làn, sóng âm nguồn, vạch onset | `features/dub/dub-timeline.tsx` (mount ở `dub-page.tsx:2454`) |
| Kéo di chuyển / kéo mép (pointer capture), snap onset / mép kề / playhead / lưới giây, Alt bỏ snap và cho chồng tối đa 0.2 s | `dub-timeline.tsx:159-238`, `timeline.js:173` `snapTime`, `:192` `snapCandidates`, `:214` `clampSegmentEdit` |
| Zoom 1–16×, vừa khung | `dub-timeline.tsx` (nút `trimmer.zoom_*`) |
| Bàn phím: ←/→ chọn hoặc nudge (Enter bật chế độ sửa), Ctrl/⌘ bước 0.1 s, Shift = mép cuối, Alt = di chuyển, `S` snap onset, Delete xóa | `dub-timeline.tsx:258-312` |
| Undo/redo 50 bước, gộp nhóm thao tác | `dub-session.ts:414-494`, `MAX_EDIT_HISTORY` `:417` |
| Chèn, tách tại con trỏ, gộp trước/sau, xóa một hoặc nhiều | `dub-session.ts:701`, `:732`, `:782`, `:644-656` |
| Resize giữ "fingerprint" cache: di chuyển thuần không làm cũ audio; resize tính lại `speed` | `timeline.js:260` `commitMoveResize`, gọi từ `dub-session.ts:810` `moveResizeDubSegment` |
| Phát thử từng đoạn, live preview | `use-dub-live-preview.ts`, `GET /dub/preview/{job_id}/{i}` |
| Đồng hồ phát chung (playhead) | `@/lib/audio/playback-clock` |
| Hàm ảo hóa cửa sổ hiển thị (chưa dùng trong `DubTimeline`) | `timeline.js:139` `visibleSegmentRange` |
| API dữ liệu: onset + peaks, audio, thumbnail, preview video, BGM | `GET /dub/onsets` (`dub_export.py:1498`), `/dub/audio`, `/dub/thumb`, `/dub/preview-video`, `/dub/bgm/*` (`dub_bgm.py`) |

**Lưu trữ:** đoạn sống trong store `dubSession` (bản nháp `dub-draft.ts`), dự án lưu snapshot qua `PUT /projects/{id}` (`projects.state_json`), job lưu `job_data` JSON trong `dub_history`. `/dub/generate` nhận `req.segments` từ client. **Không cần API "lưu đoạn" mới.**

---

## 3. Thiết kế

### 3.1 Kiểm tra timing ("timing lint")

**Hàm thuần ở client**, đặt cạnh `detectOverlaps` trong `electron/src/shared/utils/timeline.js`:

```text
lintSegments(segments, { duration, onsets?, peaks?, lang? }) → Map<id, Issue[]>
Issue = { code, severity: 'warn' | 'error', detail }
```

| `code` | Điều kiện (mặc định) | Mức |
|---|---|---|
| `overlap` | như `detectOverlaps` hiện tại | error |
| `too_short` | `end - start < 0.7 s` | warn |
| `too_long` | `end - start > 9 s` (`segmentation.MAX_DUR`) | warn |
| `cps_high` | ký tự/giây > 20 (Latin); script không dấu cách dùng ngưỡng riêng theo `_NO_SPACE_SCRIPT` của `dub_qc.py` | warn |
| `gap_jump` | khoảng trống tới đoạn kế > 6 s **và** có onset giọng nói trong khoảng đó | warn |
| `no_speech` | không có onset nào trong `[start, end]` và peaks thấp | warn |
| `out_of_range` | `end > duration` | error |
| `qc_offset` | có `qc_measured_start` và `|qc_measured_start - start| > 0.5 s` | warn |

**Lệch cố định / trôi dần (toàn file):** `estimateTimingDrift(segments, onsets)`. Ghép mỗi `start` với onset gần nhất (≤ 1.5 s), hồi quy tuyến tính `onset ≈ a·start + b`. Nếu `|b| > 0.3 s` với `a ≈ 1` thì báo **lệch cố định**. Nếu `|a − 1| > 0.002` (ví dụ 23.976/25 = 0.959) thì báo **trôi**. Chỉ báo khi ≥ 60 % số đoạn ghép được. Hiển thị một banner kèm nút **"Dời toàn bộ b giây"** hoặc **"Co giãn theo tỉ lệ a"**. Mỗi nút là một bước undo.

**Một nguồn ngưỡng duy nhất:** thêm `backend/services/timing_rules.py` chứa các hằng số. `segmentation.py`, `onset_align.py`, `subtitle_segmenter.py` import từ đây. Client nhận chúng qua export OpenAPI hoặc một endpoint nhỏ `GET /dub/timing-rules`; `tests/test_timing_rules_parity.py` so với `timeline.js` để không lệch nhau.

**Backend (tùy chọn, P1b):** `services/timing_lint.py` port cùng logic để chạy sau `/dub/import-srt`, `/dub/use-downloaded-captions`, `/dub/transcribe*`. Kết quả gắn vào response (`timing_issues`, `drift`), để client hiện cảnh báo ngay khi import. Pytest dùng chung fixture với vitest (`tests/fixtures/timing_lint/*.json`).

**Hành động sửa (dùng lại code có sẵn):**
- `too_short` / mảnh vụn → gợi ý `cleanup-segments` hoặc gộp với đoạn kề (`mergeDubSegment`).
- `qc_offset` → "Dùng thời gian đo được" (`moveResizeDubSegment` tới `qc_measured_*`).
- `no_speech` / start lệch → `S` snap onset (đã có), áp cho cả loạt.
- Lệch cố định / trôi → hàm mới `shiftScaleDubSegments(a, b)` trong `dub-session.ts`, đi qua `commitSegmentEdit`.

### 3.2 Workspace timeline đa track

```text
┌ Thanh công cụ: ⟲ ⟳ | ✂ tách tại playhead | + thêm đoạn | snap ☑ | zoom − ▬ + ⤢ | lọc vấn đề (n) ┐
│ Thước thời gian (tick theo zoom) — kéo để scrub playhead                                       │
│ V  Video     ▮▮▮▮▮▮▮▮▮▮  filmstrip (sprite thumbnail)                                         │
│ S  Phụ đề    [ 1 ][  2  ]  [ 3 ][4]   ← kéo / resize / snap / badge lint                       │
│ A  Lồng tiếng ∿∿∿ ∿∿∿∿  ∿∿  sóng âm từng seg_{lang}_{id}.wav, tràn khe tô đỏ (fit_status)      │
│ O  Giọng gốc  ∿∿∿∿∿∿∿∿∿∿  peaks + onset (đã có)                                                │
│ M  Nhạc nền   [====== bgm ======]  gain, mute                                                  │
└ Playhead dọc xuyên mọi track, đồng bộ playback-clock; Space phát/dừng                           ┘
```

**Component renderer** (thư mục mới `features/dub/timeline/`, giữ `dub-timeline.tsx` làm làn Phụ đề rồi tách dần):

| File | Vai trò |
|---|---|
| `timeline-workspace.tsx` | Khung: toolbar, ruler, danh sách track, playhead, cuộn ngang chung, zoom theo pixel/giây (thay `zoom` %), Ctrl/⌘+lăn chuột để zoom quanh con trỏ |
| `timeline-ruler.tsx` | Tick thích ứng, kéo để scrub, click để seek (`requestPlaybackSeek`) |
| `track-subtitles.tsx` | Logic gesture hiện có + ảo hóa bằng `visibleSegmentRange`; badge lint; double-click vùng trống để thêm đoạn; kéo trên vùng trống để vẽ đoạn mới |
| `track-dub-audio.tsx` | Sóng âm đoạn đã render; màu theo `fit_status` / `plan.status` |
| `track-source-audio.tsx` | Canvas peaks + onset hiện có (tách khỏi `dub-timeline.tsx`) |
| `track-video.tsx` | Filmstrip từ sprite |
| `track-bgm.tsx` | Clip BGM, gain/mute (đọc `/dub/bgm/state`) |
| `timing-issues-panel.tsx` | Danh sách lỗi lint, nhảy tới đoạn, sửa hàng loạt |
| `use-timeline-shortcuts.ts` | Phím tắt chung (bảng ở §3.4) |

State zoom/scroll/track ẩn hiện để trong một store `timelineView` riêng (không vào undo). Mọi sửa đoạn vẫn đi qua `commitSegmentEdit`, nên undo/redo, bản nháp, dự án có sẵn.

**Thêm đoạn chủ động:** `addDubSegmentAt(start, end)` trong `dub-session.ts`: chèn đúng vị trí theo thời gian, kế thừa `speaker_id`/`profile_id` của đoạn đứng trước, `text: ''`, mở ô nhập chữ ngay. Khác `insertDubSegment` (chèn sau một đoạn theo chỉ số).

**Tách tại playhead:** `splitDubSegmentAtTime(id, t)`, chia chữ theo tỉ lệ thời gian (dùng lại cách `_time_at_char` / `merge_parts` khi có word timing).

**Resize: khe hay tốc độ?** Hiện resize đặt `speed = original_duration / newDuration` (`commitMoveResize`). Trong workspace, thêm công tắc "Kéo mép = đổi khe (giữ tốc độ)" hoặc "= đổi tốc độ" (mặc định giữ như cũ để tương thích). Ghi rõ trong tooltip.

### 3.3 API backend cần thêm

| Endpoint | Mục đích | Ghi chú |
|---|---|---|
| `GET /dub/filmstrip/{job_id}?fps=&h=` | Sprite JPEG + JSON tọa độ khung | ffmpeg `fps,scale,tile`; cache trong job dir; `reject_cross_site_get`; đường dẫn qua `_job_dir_or_400` |
| `GET /dub/peaks/{job_id}?track=dub&lang=&seg=` | Peaks sóng âm cho audio lồng tiếng (từng đoạn hoặc cả track) | Dùng lại mã tính peaks của `/dub/onsets`; cache theo fingerprint đoạn |
| `GET /dub/timing-rules` | Ngưỡng lint dùng chung | Hoặc nhúng vào OpenAPI export |
| (P1b) trả thêm `timing_issues`, `drift` trong response import/transcribe | Báo ngay khi import | Thêm trường, không đổi trường cũ |

Không cần endpoint lưu đoạn: client giữ state, `/dub/generate` nhận `req.segments`, dự án lưu qua `/projects`.

### 3.4 Phím tắt (giống nhau trên mọi hệ điều hành)

Space phát/dừng · J/K/L lùi/dừng/tới · ←/→ chọn đoạn · Enter bật nudge · `B` hoặc Ctrl/⌘+B tách tại playhead · `N` thêm đoạn tại playhead · Delete xóa · `S` / Shift+S snap onset · Ctrl/⌘+Z / Ctrl/⌘+Shift+Z undo/redo · Ctrl/⌘ + lăn chuột zoom · Alt/Option khi kéo = bỏ snap. Dùng `event.metaKey || event.ctrlKey` như code hiện có. Thử trên macOS, Windows, Linux (quy tắc parity trong CLAUDE.md).

### 3.5 Dữ liệu và schema

- Đoạn nằm trong `dub_history.job_data` (JSON, `backend/core/db.py:81`) và `projects.state_json`: **không cần alembic**.
- Trường mới đều tùy chọn trên `DubSegment` (`dub-session.ts:53`): `timing_issues?` (chỉ tính, **không lưu**, suy ra lúc render), `locked?: boolean` (khóa đoạn khỏi kéo nhầm). Đọc `dub-draft.ts` phải bỏ qua trường lạ, job cũ thiếu trường thì dùng mặc định.
- BGM: state đọc từ `/dub/bgm/state`; nếu cần lưu gain/offset clip trên timeline thì thêm vào `job_data` (JSON), vẫn không cần migration.
- Chỉ khi tạo **bảng hoặc cột mới** mới phải viết alembic (theo cách hai đường hội tụ như `0008_pronunciation_dictionary`). Kế hoạch này không cần.

### 3.6 i18n (21 locale)

- Khóa mới dưới `segmentEditing.*` (đã có namespace) và khóa phẳng `segmentEditing.lint_*` / `segmentEditing.drift_*` (P1a đã dùng), sau này `segmentEditing.track_*`, `segmentEditing.shortcut_*`.
- Thêm vào cả 21 file `electron/src/renderer/src/i18n/locales/*.json` (ar, de, en, es, fr, hi, id, it, ja, ko, nl, pl, pt, ru, sv, th, tr, uk, vi, zh-CN, zh-TW) trong cùng PR.
- Chữ CJK chỉ nằm trong file locale (`tests/test_no_hardcoded_cjk.py`).
- Chạy `bun run locale:check` (trong `electron/`) và `tests/test_locale_parity.py`.
- Chuỗi có số dùng nội suy (`{{seconds}}`, `{{cps}}`, `{{count}}` có dạng số nhiều).

### 3.7 Test

| Tầng | Test |
|---|---|
| Hàm thuần client | `electron/src/shared/utils/timeline.test.js`: `lintSegments` (từng `code`, biên ngưỡng, script không dấu cách), `estimateTimingDrift` (lệch cố định, trôi 23.976→25, dữ liệu nhiễu < 60 % không báo) |
| Store | `dub-session.test.ts`: `addDubSegmentAt`, `splitDubSegmentAtTime`, `shiftScaleDubSegments` (một bước undo, giữ fingerprint khi chỉ dời) |
| Component | `dub-timeline.test.tsx` / file test mới cho workspace: badge lint, thêm đoạn bằng double-click, scrub ruler, ảo hóa (render < N phần tử với 2000 đoạn), phím tắt với cả Ctrl và Meta |
| Backend | `tests/test_timing_lint.py` (dùng chung fixture JSON với vitest), `tests/test_timing_rules_parity.py`, test endpoint filmstrip/peaks (path traversal, cache, 404 job) |
| Hồi quy "sub nhảy" | Fixture SRT lệch +2 s và SRT 25 fps trên video 23.976: phải báo đúng loại và nút sửa đưa sai số về < 0.1 s |
| Thủ công | Kéo/zoom/scrub trên Windows, macOS, Linux; job 1 giờ, 1500 đoạn: kéo mượt |

---

## 4. Các giai đoạn triển khai

| # | Nội dung | Phụ thuộc | Kết quả kiểm chứng |
|---|---|---|---|
| **P1a** | `timing_rules` dùng chung; `lintSegments` + `estimateTimingDrift`; badge lint trên làn hiện tại và danh sách đoạn; bộ lọc "chỉ đoạn có vấn đề"; banner lệch/trôi + `shiftScaleDubSegments`; cờ `qc_offset` + nút "Dùng thời gian đo được"; i18n 21 locale | Không | Vitest + test hồi quy SRT lệch/trôi xanh |
| **P1b** | `services/timing_lint.py`, gắn `timing_issues`/`drift` vào response import/transcribe; toast khi import | P1a | Pytest; import SRT lệch hiện cảnh báo ngay |
| **P2** | Khung `timeline-workspace` + ruler scrub + playhead xuyên track; tách làn Phụ đề và Giọng gốc từ `dub-timeline.tsx`; ảo hóa bằng `visibleSegmentRange`; zoom theo px/giây | P1a | Test component, 2000 đoạn mượt |
| **P3** | Thêm đoạn bằng double-click/kéo vẽ; tách tại playhead; phím tắt đầy đủ; công tắc resize khe/tốc độ; khóa đoạn | P2 | Test store + component |
| **P4** | Track audio lồng tiếng (`/dub/peaks`), track video (`/dub/filmstrip`), track nhạc nền (gain/mute) | P2; track BGM chờ nhánh nhạc nền AI ổn định | Test endpoint + render |
| **P5** | Đánh bóng: chọn nhiều đoạn bằng kéo khung, kéo nhóm, ripple delete (tùy chọn), docs `docs/` + CHANGELOG `## [Unreleased]` | P3, P4 | Docs-sync, review bot |

Mỗi giai đoạn là một PR riêng vào `main`, có mục CHANGELOG và i18n đủ 21 locale trong cùng PR.

## 5. Rủi ro và phối hợp

- **Phiên song song:** responsive/layout chung (ui-responsive), animation card, điều hướng/header, nhạc nền AI đang sửa các vùng UI liên quan. P2+ đụng `dub-page.tsx` (3208 dòng), nên làm sau khi các nhánh đó merge, rebase trước khi mở PR. Track BGM (P4) phụ thuộc kết quả nhánh nhạc nền AI.
- **Hiệu năng:** canvas cho sóng âm/filmstrip, DOM chỉ cho đoạn trong cửa sổ hiển thị. Không dùng màu alpha hay `color-mix` cho hộp đoạn (lý do ở `timeline.js:24-44`, lỗi WebView2/GPU Windows).
- **Fingerprint cache:** mọi thao tác mới phải giữ quy tắc của `commitMoveResize`: chỉ dời thì không làm cũ audio đã render.
- **Ngưỡng lint là gợi ý:** chỉ báo, không tự sửa. Người dùng bấm sửa thì là một bước undo.
- **Phát hiện trôi** cần onset từ track vocals. Khi Demucs bị bỏ qua thì giảm độ tin cậy và ẩn banner (cùng lý do `onset_align.py` tắt snap trên audio trộn).
