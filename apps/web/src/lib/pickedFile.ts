/** A file the user picked or dropped, read into memory by FileDrop. */
export interface PickedFile {
  name: string;
  type: string;
  size: number;
  data: Uint8Array;
}
