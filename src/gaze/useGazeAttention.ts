import { useEffect } from "react";
import type { FaceLandmarkerResult, NormalizedLandmark } from "@mediapipe/tasks-vision";

export type GazeStatus = "idle" | "attentive" | "away" | "unavailable";

const FRAME_INTERVAL_MS = 250;
const AWAY_DELAY_MS = 700;
const RETURN_DELAY_MS = 450;

function eyePosition(landmarks: NormalizedLandmark[], corners: [number, number], iris: number[], lids: [number, number]) {
  const firstCorner = landmarks[corners[0]];
  const secondCorner = landmarks[corners[1]];
  const upperLid = landmarks[lids[0]];
  const lowerLid = landmarks[lids[1]];
  const irisPoints = iris.map((index) => landmarks[index]).filter(Boolean);
  if (!firstCorner || !secondCorner || !upperLid || !lowerLid || irisPoints.length !== iris.length) return null;

  const width = Math.abs(secondCorner.x - firstCorner.x);
  const height = Math.abs(lowerLid.y - upperLid.y);
  if (width < 0.01 || height < 0.003) return null;
  const irisX = irisPoints.reduce((sum, point) => sum + point.x, 0) / irisPoints.length;
  const irisY = irisPoints.reduce((sum, point) => sum + point.y, 0) / irisPoints.length;
  return {
    x: (irisX - Math.min(firstCorner.x, secondCorner.x)) / width,
    y: (irisY - Math.min(upperLid.y, lowerLid.y)) / height,
  };
}

function isLookingAway(result: FaceLandmarkerResult): boolean | null {
  const landmarks = result.faceLandmarks[0];
  if (!landmarks) return null;

  const blendshapes = result.faceBlendshapes[0]?.categories ?? [];
  const blinkLeft = blendshapes.find((category) => category.categoryName === "eyeBlinkLeft")?.score ?? 0;
  const blinkRight = blendshapes.find((category) => category.categoryName === "eyeBlinkRight")?.score ?? 0;
  if (blinkLeft > 0.65 || blinkRight > 0.65) return null;

  const leftEye = eyePosition(landmarks, [33, 133], [468, 469, 470, 471, 472], [159, 145]);
  const rightEye = eyePosition(landmarks, [362, 263], [473, 474, 475, 476, 477], [386, 374]);
  if (!leftEye || !rightEye) return null;

  const horizontal = (leftEye.x + rightEye.x) / 2;
  const vertical = (leftEye.y + rightEye.y) / 2;
  return horizontal < 0.28 || horizontal > 0.72 || vertical < 0.28 || vertical > 0.72;
}

/** Estimates eye direction locally from the active solo-mode camera stream. */
export function useGazeAttention(stream: MediaStream | null, active: boolean, onStatusChange: (status: GazeStatus) => void) {
  useEffect(() => {
    const hasLiveCamera = stream?.getVideoTracks().some((track) => track.readyState === "live") ?? false;
    if (!active) {
      onStatusChange("idle");
      return;
    }
    if (!stream || !hasLiveCamera) {
      onStatusChange("unavailable");
      return;
    }

    let disposed = false;
    let frameId = 0;
    let lastFrameAt = 0;
    let lastVideoTime = -1;
    let noFaceSince = performance.now();
    let awaySince: number | null = null;
    let returnSince: number | null = null;
    let status: GazeStatus = "unavailable";
    const video = document.createElement("video");
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    onStatusChange(status);

    const updateStatus = (next: GazeStatus) => {
      if (status === next) return;
      status = next;
      onStatusChange(next);
    };

    const run = async () => {
      try {
        const [{ FaceLandmarker, FilesetResolver }] = await Promise.all([import("@mediapipe/tasks-vision")]);
        const { loadFaceLandmarkerModel } = await import("./faceLandmarkerModel");
        const visionFiles = await FilesetResolver.forVisionTasks(new URL("./mediapipe/wasm/", window.location.href).href, true);
        const detector = await FaceLandmarker.createFromOptions(visionFiles, {
          baseOptions: { modelAssetBuffer: loadFaceLandmarkerModel(), delegate: "CPU" },
          runningMode: "VIDEO",
          numFaces: 1,
          minFaceDetectionConfidence: 0.55,
          minFacePresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
          outputFaceBlendshapes: true,
        });
        if (disposed) {
          detector.close();
          return;
        }

        try {
          await video.play();
        } catch {
          detector.close();
          updateStatus("unavailable");
          return;
        }

        const detect = (now: number) => {
          if (disposed) return;
          frameId = requestAnimationFrame(detect);
          if (now - lastFrameAt < FRAME_INTERVAL_MS || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth === 0 || video.currentTime === lastVideoTime) return;
          lastFrameAt = now;
          lastVideoTime = video.currentTime;

          try {
            const gazeAway = isLookingAway(detector.detectForVideo(video, now));
            if (gazeAway === null) {
              if (now - noFaceSince >= 1_200) {
                awaySince = null;
                returnSince = null;
                updateStatus("unavailable");
              }
              return;
            }

            noFaceSince = now;
            if (gazeAway) {
              returnSince = null;
              awaySince ??= now;
              if (now - awaySince >= AWAY_DELAY_MS) updateStatus("away");
            } else {
              awaySince = null;
              if (status === "away") {
                returnSince ??= now;
                if (now - returnSince >= RETURN_DELAY_MS) {
                  returnSince = null;
                  updateStatus("attentive");
                }
              } else {
                returnSince = null;
                updateStatus("attentive");
              }
            }
          } catch {
            updateStatus("unavailable");
          }
        };
        frameId = requestAnimationFrame(detect);
        return () => detector.close();
      } catch {
        if (!disposed) updateStatus("unavailable");
      }
      return undefined;
    };

    let closeDetector: (() => void) | undefined;
    void run().then((close) => {
      if (disposed) close?.();
      else closeDetector = close;
    });
    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      closeDetector?.();
      video.pause();
      video.srcObject = null;
      onStatusChange("idle");
    };
  }, [active, onStatusChange, stream]);
}
