# Cut the stepped emulator frames into the store videos.
#   python3 assemble.py <frames_dir> <out_dir> a-b [c-d ...]   (inclusive frame ranges, 30 fps)
# Cleans the emulator's rounded corners, camera hole and gesture bar, then writes
#   appstore-1920x886.mp4  (App Store app preview: H.264 High, 30 fps, stereo AAC)
#   youtube-1920x1080.mp4  (Play promo video, letterboxed on the app's navy)
# The clean-up coordinates fit the CueMaster_Test emulator at 2856x1280 (corner radius about
# 174 px, camera hole on the left edge, gesture bar at the bottom centre); re-measure for another.
import os, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from PIL import Image

NAVY = (4, 17, 28)


def clean(im):
    px = im.load()
    W, H = im.size

    def patch(inside, x0, y0, x1, y1, dx, dy):
        # Cover a mask with the felt texture found (dx, dy) away, so no flat patch shows.
        for y in range(y0, y1):
            for x in range(x0, x1):
                if inside(x, y):
                    px[x, y] = px[x + dx, y + dy]

    R = 174  # screen corner radius; the mask takes 4 px more for the anti-aliased edge
    for cx, cy in ((R, R), (W - R, R), (R, H - R), (W - R, H - R)):
        x0, y0 = (0 if cx == R else cx), (0 if cy == R else cy)
        out = lambda x, y, cx=cx, cy=cy: (x - cx) ** 2 + (y - cy) ** 2 > (R - 4) ** 2
        patch(out, x0, y0, x0 + R, y0 + R, 0, 190 if cy == R else -190)
    hole = lambda x, y: (x - 101.5) ** 2 + (y - 639.5) ** 2 <= 52**2  # camera hole x 53-150 y 591-688
    patch(hole, 45, 583, 160, 697, 0, -130)
    patch(lambda x, y: True, 1255, 1228, 1601, 1261, -350, 0)  # gesture bar x 1266-1588 y 1238-1249
    return im


def work(job):
    src, n, out = job
    im = clean(Image.open(src).convert("RGB"))
    app = im.crop((41, 0, im.width - 41, im.height)).resize((1920, 886), Image.LANCZOS)
    app.save(f"{out}/app/{n:05d}.jpg", quality=95)
    yt = Image.new("RGB", (1920, 1080), NAVY)
    yt.paste(im.resize((1920, 861), Image.LANCZOS), (0, 110))
    yt.save(f"{out}/yt/{n:05d}.jpg", quality=95)


def encode(pattern, frames, dest, size_note):
    dur = frames / 30
    fade = f"fade=t=in:st=0:d=0.4,fade=t=out:st={dur - 0.7:.2f}:d=0.7"
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-framerate", "30", "-i", pattern,
         "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
         "-vf", fade, "-c:v", "libx264", "-preset", "slow", "-profile:v", "high", "-level", "4.0",
         "-pix_fmt", "yuv420p", "-r", "30", "-b:v", "10M", "-maxrate", "12M", "-bufsize", "12M",
         "-c:a", "aac", "-b:a", "256k", "-shortest", "-movflags", "+faststart", dest],
        check=True,
    )
    print("wrote", dest, f"{dur:.2f} s", size_note)


if __name__ == "__main__":
    frames, out, *ranges = sys.argv[1:]
    for d in ("app", "yt"):
        os.makedirs(f"{out}/{d}", exist_ok=True)
        for f in os.listdir(f"{out}/{d}"):
            os.remove(f"{out}/{d}/{f}")
    picks = [i for r in ranges for i in range(int(r.split("-")[0]), int(r.split("-")[1]) + 1)]
    jobs = [(f"{frames}/f{i:05d}.png", n, out) for n, i in enumerate(picks)]
    with ProcessPoolExecutor() as ex:
        list(ex.map(work, jobs, chunksize=8))
    encode(f"{out}/app/%05d.jpg", len(picks), f"{out}/appstore-1920x886.mp4", "1920x886")
    encode(f"{out}/yt/%05d.jpg", len(picks), f"{out}/youtube-1920x1080.mp4", "1920x1080")
