type InterviewTranscriptEvent = { id: string; text: string; timestamp: number };
type InterviewMetrics = { speechRateWpm: number; fillerCount: number; silenceCount: number };
type AudioChunkPayload = { sessionId: string; sequence: number; mimeType: string; data: ArrayBuffer };

interface Window {
  jobuhan: {
    runtime: {
      electron: string;
      node: string;
      platform: string;
    };
    window: {
      minimize: () => Promise<void>;
      toggleMaximize: () => Promise<void>;
      close: () => Promise<void>;
      openJoin: () => Promise<void>;
    };
    audio: {
      sendChunk: (chunk: AudioChunkPayload) => void;
    };
    transcript: {
      onPartial: (listener: (event: InterviewTranscriptEvent) => void) => () => void;
      onFinal: (listener: (event: InterviewTranscriptEvent) => void) => () => void;
      onMetrics: (listener: (metrics: InterviewMetrics) => void) => () => void;
    };
  };
}
