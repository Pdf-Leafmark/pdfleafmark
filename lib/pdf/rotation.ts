// SPDX-License-Identifier: AGPL-3.0-only
/** Page rotation, in clockwise right angles, as PDF's /Rotate stores it. Shared by organize and rotate. */

export type Rotation = 0 | 90 | 180 | 270;

export const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];

export const isRotation = (value: unknown): value is Rotation => ROTATIONS.includes(value as Rotation);

/** Brings any angle to the nearest right angle from 0 to 270: -90 -> 270, 450 -> 90. */
export const normaliseRotation = (angle: number): Rotation =>
  ((((Math.round(angle / 90) * 90) % 360) + 360) % 360) as Rotation;
