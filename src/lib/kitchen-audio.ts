/**
 * 주방 튀김기·환풍기 소음 돌파용 200%(+6dB) 강제 증폭 오디오 엔진
 */

export const KITCHEN_BOOST_GAIN = 2.0; // 200% (+6.02dB)

const masterBoostCache = new WeakMap<AudioContext, AudioNode>();
const mediaSourceCache = new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>();

/**
 * AudioContext 당 1회만 마스터 증폭기(200% / +6dB) -> 클리핑 방지 압축기 -> 스피커 출력 체인을 구성합니다.
 */
export function getBoostedAudioDestination(audioCtx: AudioContext): AudioNode {
  const cached = masterBoostCache.get(audioCtx);
  if (cached) return cached;

  const masterGain = audioCtx.createGain();
  masterGain.gain.value = KITCHEN_BOOST_GAIN;

  if (typeof audioCtx.createDynamicsCompressor === 'function') {
    const compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-6, audioCtx.currentTime);
    compressor.knee.setValueAtTime(12, audioCtx.currentTime);
    compressor.ratio.setValueAtTime(8, audioCtx.currentTime);
    compressor.attack.setValueAtTime(0.002, audioCtx.currentTime);
    compressor.release.setValueAtTime(0.15, audioCtx.currentTime);
    masterGain.connect(compressor);
    compressor.connect(audioCtx.destination);
  } else {
    masterGain.connect(audioCtx.destination);
  }

  masterBoostCache.set(audioCtx, masterGain);
  return masterGain;
}

/**
 * <audio> 요소(WAV 한국어 안내 음성 등)를 Web Audio API 200%(+6dB) 증폭 회로에 연결해 재생합니다.
 */
export function playBoostedAudioElement(
  audioCtx: AudioContext | null,
  audioElem: HTMLAudioElement,
  onFallback?: () => void
): void {
  try {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      if (!mediaSourceCache.has(audioElem)) {
        const src = audioCtx.createMediaElementSource(audioElem);
        src.connect(getBoostedAudioDestination(audioCtx));
        mediaSourceCache.set(audioElem, src);
      }
    }
  } catch {
    // createMediaElementSource 미지원/제한 시 일반 최대 음량(1.0)으로 안전 폴백
  }

  audioElem.currentTime = 0;
  audioElem.volume = 1.0;
  const playPromise = audioElem.play();
  if (playPromise !== undefined && onFallback) {
    playPromise.catch(() => {
      onFallback();
    });
  }
}
