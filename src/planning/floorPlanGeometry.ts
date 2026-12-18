/**
 * Pure 2D floor-plan geometry helpers sharing ONE right-handed camera basis convention.
 * Camera at (0,0) looking toward (0,10) -> +x east is screen-right.
 */

export type Point2D = { x: number; y: number };

const normalize = (v: Point2D): Point2D => {
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-9) return { x: 0, y: 1 };
  return { x: v.x / len, y: v.y / len };
};

const cameraBasis = (cameraPos: Point2D, lookTarget: Point2D): { forward: Point2D; right: Point2D } => {
  const forward = normalize({ x: lookTarget.x - cameraPos.x, y: lookTarget.y - cameraPos.y });
  // Screen-right in 2D (x east, y north): rotate forward 90° clockwise -> (forward.y, -forward.x).
  const right: Point2D = { x: forward.y, y: -forward.x };
  return { forward, right };
};

export const computeEyelineScreenDirection = (
  cameraPos: Point2D,
  subjectPos: Point2D,
  targetPos: Point2D,
  tolerance = 0.25,
): 'left' | 'right' | 'camera' => {
  const { right } = cameraBasis(cameraPos, subjectPos);
  const toTarget = normalize({ x: targetPos.x - subjectPos.x, y: targetPos.y - subjectPos.y });
  const sideDot = toTarget.x * right.x + toTarget.y * right.y;
  if (Math.abs(sideDot) <= tolerance) return 'camera';
  return sideDot > 0 ? 'right' : 'left';
};

export const cameraSideOfAxis = (a: Point2D, b: Point2D, cameraPos: Point2D): 'A' | 'B' => {
  const cross = (b.x - a.x) * (cameraPos.y - a.y) - (b.y - a.y) * (cameraPos.x - a.x);
  return cross >= 0 ? 'A' : 'B';
};

export const reflectPointAcrossLine = (p: Point2D, lineA: Point2D, lineB: Point2D): Point2D => {
  const dx = lineB.x - lineA.x;
  const dy = lineB.y - lineA.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return { ...p };
  const t = ((p.x - lineA.x) * dx + (p.y - lineA.y) * dy) / lenSq;
  const projX = lineA.x + t * dx;
  const projY = lineA.y + t * dy;
  return {
    x: Number((2 * projX - p.x).toFixed(4)),
    y: Number((2 * projY - p.y).toFixed(4)),
  };
};

export const flipScreenPlacement = (
  placement: 'left-third' | 'center-left' | 'center' | 'center-right' | 'right-third',
): 'left-third' | 'center-left' | 'center' | 'center-right' | 'right-third' => {
  const map: Record<typeof placement, typeof placement> = {
    'left-third': 'right-third',
    'center-left': 'center-right',
    center: 'center',
    'center-right': 'center-left',
    'right-third': 'left-third',
  };
  return map[placement];
};

export const deriveLightingDirectionFromPoint = (
  cameraPos: Point2D,
  subjectPos: Point2D,
  lightPos: Point2D,
): string => {
  const { right, forward } = cameraBasis(cameraPos, subjectPos);
  const rel = normalize({ x: lightPos.x - subjectPos.x, y: lightPos.y - subjectPos.y });
  const rDot = rel.x * right.x + rel.y * right.y;
  const fDot = rel.x * forward.x + rel.y * forward.y;
  const side = Math.abs(rDot) < 0.25 ? 'center' : rDot > 0 ? 'frame right' : 'frame left';
  const depth = Math.abs(fDot) < 0.25 ? 'side' : fDot > 0 ? 'backlight' : 'key front';
  return `${depth} from ${side}`;
};

export const fixedLandmarksVisible = (
  cameraPos: Point2D,
  lookTarget: Point2D,
  landmarks: Array<{ id: string; pos: Point2D }>,
  halfFovCos = Math.cos((55 * Math.PI) / 180),
): string[] => {
  const { forward } = cameraBasis(cameraPos, lookTarget);
  return landmarks
    .filter((lm) => {
      const dir = normalize({ x: lm.pos.x - cameraPos.x, y: lm.pos.y - cameraPos.y });
      return dir.x * forward.x + dir.y * forward.y >= halfFovCos;
    })
    .map((lm) => lm.id);
};
