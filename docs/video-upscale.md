# Upscale video (Tools → Upscale video)

Enlarges a video to **1080p** on this computer. The short side of the picture
as it is shown becomes 1080 pixels (a portrait clip comes out 1080 wide), the
aspect ratio is kept, including anamorphic sources with non-square pixels such
as DVDs, and the sound is copied unchanged. The result is an H.264 MP4 with
square pixels, tagged BT.709, that you can preview and save.

## Engine

| Part | Project | Licence |
| --- | --- | --- |
| Upscaler program | [`realesrgan-ncnn-vulkan`](https://github.com/xinntao/Real-ESRGAN-ncnn-vulkan) | MIT |
| Models `realesrgan-x4plus`, `realesr-animevideov3` | [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) | BSD-3-Clause |

The program runs the models on the graphics card through **Vulkan**, so the
same default works on NVIDIA, AMD and Intel GPUs on Windows and Linux, and on
Macs through MoltenVK. It needs no Python packages, no PyTorch and no CUDA.

Two models are offered:

- **General** (`realesrgan-x4plus`, ×4) for filmed video. Better detail, slower.
- **Animation** (`realesr-animevideov3`, ×2/×3/×4) for cartoons and anime. Small
  and fast; the smallest scale that reaches 1080p is used.

The model's output is scaled to exactly 1080p with Lanczos.

## Download (sanctioned network call)

Nothing is downloaded until the user clicks **Download and install** on the
page, which first states the size (about 45–52 MB) and the origin. The pinned
release asset `v0.2.5.0` (`realesrgan-ncnn-vulkan-20220424-<windows|macos|ubuntu>.zip`)
is fetched from GitHub Releases of `xinntao/Real-ESRGAN`, checked against its
recorded size and SHA-256, and only the program, its OpenMP runtime on Windows
and the model files are extracted into `<data dir>/media_tools/realesrgan-20220424/`.
A one-frame test upscale then proves the program runs and a Vulkan GPU answers;
if it fails, nothing is installed. The app works fully without this download.

## Platforms and requirements

| Platform | Build |
| --- | --- |
| Windows x64 (ARM64 through x64 emulation) | `windows` zip |
| macOS Apple Silicon and Intel | `macos` zip (universal binary) |
| Linux x64 | `ubuntu` zip; needs a Vulkan driver (`libvulkan1` plus Mesa or the vendor driver) |
| Linux ARM64 | not available: the page says so |

A GPU with Vulkan support is required; 4 GB of video memory or more is
recommended for the General model. Without a Vulkan GPU the install stops with
"No graphics card with Vulkan support was found".

## How a job runs

1. The video is uploaded to the local backend and probed with ffprobe.
2. ffmpeg extracts the frames at the source's exact average frame rate (constant
   rate, so variable-rate phone clips keep audio sync). ffmpeg older than 5.1,
   which lacks `-fps_mode`, is retried with `-vsync cfr`.
3. Frames are upscaled in batches of 120; each batch is scaled to 1080p with
   the BT.709 matrix and encoded as a segment, so enlarged frames never pile up
   on disk.
4. The segments are joined and the original audio is copied in (AAC fallback
   for codecs MP4 cannot hold).

The job runs in the backend: leaving the page does not stop it, and coming back
shows its progress. **Cancel** stops the upscaler and ffmpeg at once and removes
the scratch files. One job runs at a time and it shares the GPU lock with
dubbing (music generation waits). Free disk space is checked before starting;
the upload itself is first spooled by the web server to the system temporary
folder, so a large video briefly needs about twice its size free. The latest
result is kept until the next upscale starts, which also removes scratch files
left by a backend that quit mid-job. Quitting the backend stops a running job.

## API

| Route | Purpose |
| --- | --- |
| `GET /video-upscale/status` | install state, platform support, download size, active job |
| `GET /video-upscale/install-stream` | SSE install (local, admin, desktop only) |
| `POST /video-upscale/jobs` | multipart `video` + `model`; starts a job |
| `GET /video-upscale/jobs/{id}` | progress, stage, error code |
| `POST /video-upscale/jobs/{id}/cancel` | stop the job |
| `GET /video-upscale/jobs/{id}/result` | the upscaled MP4 |

Errors carry a code (`already_hd`, `no_vulkan_gpu`, `gpu_out_of_memory`,
`disk_full`, `busy`, …) that the page turns into a translated explanation.

Planned follow-ups (frame interpolation, face restoration, deinterlacing, 4K,
denoising, presets) are tracked in `PLAN-video-upscale.md`.
