import model00 from "./model/face_landmarker_00.b64?raw";
import model01 from "./model/face_landmarker_01.b64?raw";
import model02 from "./model/face_landmarker_02.b64?raw";
import model03 from "./model/face_landmarker_03.b64?raw";
import model04 from "./model/face_landmarker_04.b64?raw";
import model05 from "./model/face_landmarker_05.b64?raw";
import model06 from "./model/face_landmarker_06.b64?raw";
import model07 from "./model/face_landmarker_07.b64?raw";

export function loadFaceLandmarkerModel(): Uint8Array {
  const parts = [model00, model01, model02, model03, model04, model05, model06, model07];
  const byteLength = parts.reduce((total, part) => total + part.length / 4 * 3 - (part.endsWith("==") ? 2 : part.endsWith("=") ? 1 : 0), 0);
  const model = new Uint8Array(byteLength);
  let offset = 0;
  for (const part of parts) {
    const decoded = atob(part);
    for (let index = 0; index < decoded.length; index += 1) model[offset++] = decoded.charCodeAt(index);
  }
  return model;
}
