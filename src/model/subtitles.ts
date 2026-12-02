import type { Block } from './snapshot';

export interface SubtitleCollection {
  blocks: Block[];
  hasVideo: boolean;
  notice?: string;
}

function videosIn(root: Document | Element): HTMLVideoElement[] {
  if (root instanceof HTMLVideoElement) return [root];
  return Array.from(root.querySelectorAll('video'));
}

export function collectSubtitles(root: Document | Element): SubtitleCollection {
  const videos = videosIn(root);
  const documentVideos = videosIn(root instanceof Document ? root : root.ownerDocument);
  const blocks: Block[] = [];

  videos.filter(video => !video.closest('[data-workveil-rule="hide"]')).forEach(video => {
    const videoIndex = documentVideos.indexOf(video) + 1;
    Array.from(video.textTracks).forEach((track, trackOffset) => {
      if (track.kind !== 'captions' && track.kind !== 'subtitles') return;
      // Read only what the browser has already exposed. A disabled track with
      // cached cues remains readable; a null cue list is never forced to load.
      let cues: TextTrackCueList | null;
      try {
        cues = track.cues;
      } catch {
        return;
      }
      if (!cues) return;

      Array.from(cues).forEach((cue, cueOffset) => {
        const cueText = (cue as TextTrackCue & { text?: unknown }).text;
        if (typeof cueText !== 'string') return;
        const text = (typeof VTTCue !== 'undefined' && cue instanceof VTTCue
          ? cue.getCueAsHTML().textContent ?? cueText : cueText).trim();
        const startSeconds = cue.startTime;
        const endSeconds = cue.endTime;
        if (!text || !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || startSeconds < 0 || endSeconds < startSeconds) return;
        blocks.push({
          id: `subtitle-v${videoIndex}-t${trackOffset + 1}-c${cueOffset + 1}`,
          kind: 'subtitle',
          text,
          anchor: { fragment: video.id || undefined, quote: text },
          startSeconds,
          endSeconds,
          trackLabel: track.label.trim() || undefined,
          videoId: video.id || undefined,
          videoIndex,
          trackIndex: trackOffset + 1,
        });
      });
    });
  });

  if (!videos.length) return { blocks, hasVideo: false, notice: '当前区域没有视频。' };
  if (!blocks.length) return { blocks, hasVideo: true, notice: '当前区域包含视频，但没有可读取的字幕。' };
  return { blocks, hasVideo: true };
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00:00.000';
  const totalMilliseconds = Math.floor(seconds * 1000);
  const milliseconds = totalMilliseconds % 1000;
  const totalSeconds = Math.floor(totalMilliseconds / 1000);
  const second = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minute = totalMinutes % 60;
  const hour = Math.floor(totalMinutes / 60);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`;
}

export function seekSubtitle(block: Block, root: Document | Element = document): boolean {
  if (block.kind !== 'subtitle' || !Number.isFinite(block.startSeconds) || block.startSeconds! < 0) return false;
  const videos = videosIn(root);
  let video: HTMLVideoElement | undefined;
  if (block.videoId) video = videos.find((candidate) => candidate.id === block.videoId);
  else if (block.videoIndex !== undefined) video = videos[block.videoIndex - 1];
  if (!video) return false;

  try {
    video.currentTime = block.startSeconds!;
    return true;
  } catch {
    return false;
  }
}
