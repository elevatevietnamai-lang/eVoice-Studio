# PLAN — Nâng cấp video (kiểu Topaz Video AI) cho eVoice

Trạng thái ngày 2026-12-05. Phần MVP đã xong trên nhánh `feat/video-upscale`: Tools → Upscale video
đưa video lên 1080p bằng Real-ESRGAN ncnn/Vulkan. Kiến trúc chi tiết xem `docs/video-upscale.md`.

## Ràng buộc chung cho mọi mục

- Chỉ dùng code, engine và trọng số có giấy phép cho phép dùng thương mại: MIT, BSD, Apache-2.0.
  Không dùng GPL/LGPL, GSAP, Remotion. Không dùng Video2X hay Upscayl (AGPL), cũng không dùng hay dịch ngược Topaz.
- Mỗi lần tải phải do người dùng bấm, sau khi giao diện đã ghi rõ dung lượng và nguồn tải.
  Bản tải được ghim phiên bản, kiểm SHA-256 và ghi vào danh sách cuộc gọi mạng được phép
  trong CLAUDE.md, AGENTS.md và `.github/CONTRIBUTING.md`.
- Mặc định phải chạy được trên Windows, macOS và Linux. Ưu tiên chương trình ncnn/Vulkan vì không cần torch.
  Tính năng chỉ chạy được với CUDA phải là tuỳ chọn bật thêm, không được là mặc định.
- ffmpeg đã là engine media của app. Nó chạy như một chương trình riêng, không link vào app, nên dùng
  bộ lọc của ffmpeg không thêm phụ thuộc mới. Chỉ dùng các bộ lọc có trong bản build LGPL; tránh
  bộ lọc chỉ có khi bật `--enable-gpl` (ví dụ `hqdn3d`, `pp`).
- Một job dùng GPU tại một thời điểm (`gpu_exclusive`). Tiến độ, nút huỷ, mã lỗi có bản dịch,
  đủ 21 ngôn ngữ. Có test kiểu fail-before/pass-after, có mục CHANGELOG.

## Đối chiếu model Topaz với lựa chọn mở

| Topaz | Việc nó làm | Lựa chọn mở | Giấy phép | Ghi chú |
| --- | --- | --- | --- | --- |
| Proteus, Artemis | Làm nét, khử nhiễu chung | Real-ESRGAN `realesrgan-x4plus`, `realesr-general-x4v3` (có nút chỉnh mức khử nhiễu) | BSD-3-Clause | `x4plus` đã có trong MVP. |
| Gaia | Upscale nguồn đẹp | Real-ESRGAN, Real-CUGAN ncnn | BSD-3 / MIT | Real-CUGAN mạnh với nguồn hoạt hình sạch. |
| Iris | Phục hồi khuôn mặt | GFPGAN v1.4 (bản kiến trúc "clean") | Apache-2.0 (xem cảnh báo) | Không dùng CodeFormer: giấy phép S-Lab 1.0 chỉ cho phi thương mại. |
| Chronos, Apollo, Aion | Nội suy khung, quay chậm | RIFE qua rife-ncnn-vulkan | MIT | Chạy Vulkan giống MVP. |
| Starlight | Phục hồi kiểu diffusion | SeedVR2 | Apache-2.0 | Quá nặng cho máy người dùng, chỉ để tham khảo. |
| — | Bỏ xen dòng | ffmpeg `bwdif` / `yadif` | Bộ lọc LGPL của ffmpeg | Không cần tải thêm gì. |

## Các mục còn lại, theo thứ tự đề xuất

### 1. Preset theo loại nguồn và upscale 4K (nhỏ, nên làm trước)

- Preset gồm: Phim quay thật (`x4plus`), Hoạt hình (`animevideov3`), Video điện thoại nén mạnh
  (`realesr-general-x4v3` có mức khử nhiễu), Ảnh tĩnh hoặc slideshow.
- Mục tiêu đầu ra: 1080p, 1440p hoặc 4K (cạnh ngắn 2160). `plan_output` đã có sẵn tham số hoá được,
  chỉ cần đổi `TARGET_SHORT_SIDE` thành lựa chọn của job.
- 4K từ nguồn 480p cần ×4.5, nên phải upscale ×4 rồi Lanczos phần còn lại. Cần ước lượng thời gian
  và dung lượng trước khi chạy, và cảnh báo khi video dài.
- Model `realesr-general-x4v3` không có trong zip ncnn v0.2.5.0, chỉ có file `.pth`. Phải chuyển sang ncnn
  (pnnx) và tự host bản đã chuyển, ghim SHA-256. Hoặc dùng Real-CUGAN ncnn (MIT) có sẵn mức khử nhiễu.
- Test: bảng preset → lệnh; kích thước 4K đúng tỉ lệ; ước lượng dung lượng.

### 2. Bỏ xen dòng (deinterlace)

- ffmpeg `bwdif` (mặc định) hoặc `yadif`, chạy ở bước tách khung, trước khi upscale.
- Tự phát hiện bằng `idet` trên khoảng 200 khung đầu. Người dùng có thể bật hoặc tắt thủ công.
- Tuỳ chọn `bwdif=mode=send_field` để nhân đôi số khung (50i thành 50p).
- Không cần tải thêm gì. Test: clip xen dòng tổng hợp bằng `lavfi` + `interlace`, rồi kiểm `idet` sau khi xử lý.

### 3. Nội suy khung / quay chậm: RIFE (rife-ncnn-vulkan, MIT)

- Bản ghim từ `nihui/rife-ncnn-vulkan` Releases (zip có model RIFE v4.x, MIT từ Practical-RIFE), tải theo đúng
  cách của Real-ESRGAN: đồng ý, SHA-256, chạy thử một cặp khung.
- Chế độ: ×2/×4 fps (24 thành 48/60), và quay chậm (giữ fps, kéo dài thời lượng, audio tắt hoặc kéo giãn có giữ cao độ).
- Lệnh `rife-ncnn-vulkan -i in -o out -m rife-v4.6 -n <số khung đích>`. Ghép theo batch như MVP để giới hạn ổ đĩa.
- Thứ tự khi bật cùng upscale: nội suy ở độ phân giải thấp trước, upscale sau (rẻ hơn nhiều lần).
- Rủi ro: cảnh cắt cảnh tạo khung nhoè. Dùng phát hiện cảnh của ffmpeg (`select='gt(scene,0.3)'`) để không nội suy qua điểm cắt.

### 4. Phục hồi khuôn mặt: GFPGAN v1.4 (Apache-2.0)

- **Cảnh báo giấy phép:** file LICENSE của GFPGAN ghi Apache-2.0 *trừ* các thành phần bên thứ ba,
  trong đó có StyleGAN2 theo NVIDIA Source Code License, tức là chỉ cho phi thương mại. Chỉ được dùng
  kiến trúc `GFPGANv1Clean` (viết lại bằng PyTorch thuần, không có custom op `upfirdn2d`/`fused_act` của NVIDIA)
  và trọng số v1.3/v1.4 dành cho bản clean. Phải duyệt lại bằng `scripts/check_model_licenses.py` và
  `docs/licensing/` trước khi bật.
- Phát hiện mặt: RetinaFace qua facexlib (MIT). Kiểm riêng giấy phép trọng số detector.
- Không có bản ncnn chính thức. Hướng đi: xuất ONNX rồi chạy bằng onnxruntime (DirectML trên Windows,
  CoreML trên macOS, CUDA/ROCm hoặc CPU trên Linux) trong venv riêng, giống engine hardsub.
- Pipeline: chạy sau upscale, trên khung đã phóng, có thanh trộn độ mạnh (0–100%) để tránh mặt "nhựa".
- CodeFormer bị loại (S-Lab License 1.0, phi thương mại).

### 5. Chất lượng cao, chỉ khi có CUDA: BasicVSR++ / FlashVSR(+)

- BasicVSR++ (Apache-2.0, qua mmagic hoặc repo gốc): super-resolution theo chuỗi khung, ổn định
  theo thời gian tốt hơn xử lý từng khung. Nặng; cần CUDA và VRAM từ 8 GB.
- FlashVSR / FlashVSR+ (Apache-2.0, dựa trên Wan2.1 Apache-2.0): diffusion một bước, gần thời gian thực
  trên GPU lớn, chất lượng gần Starlight. Cần CUDA, VRAM 12–24 GB trở lên.
- Đây là engine tuỳ chọn, cài trong venv riêng (uv, khoá hash) như các sidecar engine khác. Chỉ hiện khi máy
  có CUDA. Nếu không có, giao diện ghi rõ lý do, còn mặc định Real-ESRGAN vẫn chạy trên mọi nền tảng.
  Việc này không vi phạm quy tắc parity vì tăng tốc phần cứng được phép khác nhau giữa các máy.
- Phải duyệt giấy phép trọng số trên Hugging Face, không chỉ repo code.

### 6. Diffusion kiểu Starlight: SeedVR2 (Apache-2.0), chỉ để tham khảo

- SeedVR2 3B/7B: phục hồi một bước rất tốt nhưng cần 24–80 GB VRAM, xử lý chậm. Không đưa vào app.
- Theo dõi bản lượng tử hoá hoặc distill. Đánh giá lại khi chạy được trong khoảng 12 GB.

### 7. Khử nhiễu

- Nhẹ: ffmpeg `nlmeans` (LGPL, chậm) hoặc `atadenoise`. Không dùng `hqdn3d` vì chỉ có trong bản GPL.
- Theo model: `realesr-general-x4v3` với mức khử nhiễu (xem mục 1), hoặc Real-CUGAN với mức denoise 0–3.
- Đặt trước upscale để không phóng to nhiễu.

## Việc kỹ thuật nên làm thêm cho MVP

- Tốc độ: hiện tại mất khoảng 150 giây cho 7,5 giây video 480p ×3 trên RTX 3060. Phần lớn thời gian nằm ở
  việc ghi và đọc PNG. Thử `-f jpg` với chất lượng cao cho khung trung gian, tinh chỉnh tham số luồng
  `-j load:proc:save`, và ghép GPU encoder (NVENC/VideoToolbox/AMF) khi có.
- Tiếp tục job sau khi backend khởi động lại: hiện job chỉ nằm trong bộ nhớ.
- Ghi credit Real-ESRGAN (BSD-3) vào mục About (`docs/model-credits.md`) khi bản tải được phân phối lại.
  Hiện app tải trực tiếp từ upstream.
- Chạy smoke test thật trên macOS (MoltenVK) và Linux (Mesa/NVIDIA). Hiện mới chạy thật trên Windows.
