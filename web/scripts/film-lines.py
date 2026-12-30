"""
@file film-lines.py
@description Traces a film's own sound as the lines /fundacja's opening draws
 (src/scripts/film-lines.ts): every tone the microphones held for a while, on a pitch axis, with
 its strength. Many of them are overtones, so the drawing is neither the singers' parts nor a
 score, and nothing on the site may call it either.

 RUN IT AGAIN WHEN THE FILM IS RE-CUT. The drawing keeps time with the film by its seconds alone.
 The file carries the traced film's name, and the build of /fundacja stops when `lib/videos.ts`
 names another one.

 THE SAMPLE RATE IS PART OF THE DRAWING. It sets the analysis window's length, so another rate
 finds other lines.

 THE FILE. `lines` is sorted by start; each line is whole numbers:
 [start in cs, length in cs, strength 0-100, first pitch, then each pitch's step from the last],
 the pitches in 1/PITCH_STEPS of a semitone (MIDI), evenly spaced over the line's length.

 Needs ffmpeg on the PATH and numpy + scipy in the Python that runs it; neither the site nor the
 backend depends on them.

   python scripts/film-lines.py public/video/landing-modal.21190d6c.mp4 src/data/filmLines/landing-modal.json
"""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.signal import find_peaks, stft

RATE = 11025
WINDOW, HOP = 4096, 512
LOW, HIGH = 45, 84  # A2 to C6, in MIDI notes
GRID_STEP = 0.1
PEAKS_AT_ONCE = 9
# A ridge goes on while the next peak is this near in pitch, and survives a gap this short.
MAX_LEAP, MAX_GAP = 0.75, 0.09
# A shorter tone is an articulation, not a tone held.
MIN_HELD = 0.42
STRENGTH_RANGE_DB = 34
POINT_EVERY = 0.18
PITCH_STEPS = 20


def film_sound(film: Path) -> np.ndarray:
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(film), "-vn", "-ac", "1", "-ar", str(RATE), "-f", "s16le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768


def ridges(sound: np.ndarray) -> list[list[tuple[float, float, float]]]:
    """The spectrum's peaks joined through time: lists of (second, pitch, dB)."""
    freqs, times, spectrum = stft(sound, RATE, nperseg=WINDOW, noverlap=WINDOW - HOP, nfft=WINDOW * 2)
    level = 20 * np.log10(np.abs(spectrum) + 1e-7)
    grid = np.arange(LOW, HIGH, GRID_STEP)
    at = 440 * 2 ** ((grid - 69) / 12)
    pitched = np.stack([np.interp(at, freqs, level[:, i]) for i in range(level.shape[1])], 1)
    pitched = gaussian_filter1d(pitched, 1.6, axis=1)

    ended, live = [], []
    for i, now in enumerate(times):
        column = pitched[:, i]
        peaks, _ = find_peaks(column, prominence=7, height=max(column.max() - 26, -72), distance=7)
        free = list(peaks[np.argsort(-column[peaks])[:PEAKS_AT_ONCE]])
        going = []
        for ridge in live:
            last_time, last_pitch, _ = ridge[-1]
            nearest = min(free, key=lambda p: abs(grid[p] - last_pitch), default=None)
            if nearest is not None and abs(grid[nearest] - last_pitch) < MAX_LEAP:
                ridge.append((now, float(grid[nearest]), float(column[nearest])))
                free.remove(nearest)
                going.append(ridge)
            elif now - last_time < MAX_GAP:
                going.append(ridge)
            else:
                ended.append(ridge)
        live = going + [[(now, float(grid[p]), float(column[p]))] for p in free]
    return ended + live


def held_lines(found: list[list[tuple[float, float, float]]]) -> list[list[int]]:
    loudest = max(level for ridge in found for *_, level in ridge)
    lines = []
    for ridge in found:
        start, end = ridge[0][0], ridge[-1][0]
        if end - start < MIN_HELD:
            continue
        seconds = np.array([point[0] for point in ridge])
        pitch = gaussian_filter1d(np.array([point[1] for point in ridge]), 3)
        mean_level = np.mean([point[2] for point in ridge])
        strength = np.clip((mean_level - (loudest - STRENGTH_RANGE_DB)) / STRENGTH_RANGE_DB, 0.05, 1)
        count = max(2, round((end - start) / POINT_EVERY) + 1)
        points = np.rint(np.interp(np.linspace(start, end, count), seconds, pitch) * PITCH_STEPS).astype(int)
        lines.append(
            [
                round(start * 100),
                round((end - start) * 100),
                round(float(strength) * 100),
                int(points[0]),
                *(int(step) for step in np.diff(points)),
            ]
        )
    return sorted(lines)


def main() -> None:
    film, out = Path(sys.argv[1]), Path(sys.argv[2])
    sound = film_sound(film)
    lines = held_lines(ridges(sound))
    drawing = {
        "film": film.name,
        "duration": round(len(sound) / RATE, 2),
        "low": LOW,
        "high": HIGH,
        "pitchSteps": PITCH_STEPS,
        "lines": lines,
    }
    out.write_text(json.dumps(drawing, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(lines)} lines over {drawing['duration']} s -> {out}")


if __name__ == "__main__":
    main()
