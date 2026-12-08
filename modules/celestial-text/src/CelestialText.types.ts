/** Where each line of the description's text box sits, in dp, inside its padding. */
export type LinesEvent = {
  /** The text box's view */
  tag: number;
  /** Length of the text these lines belong to */
  length: number;
  /** Where each line starts in the text */
  from: number[];
  top: number[];
  height: number[];
  baseline: number[];
  left: number[];
  width: number[];
  /** Height of a small "x" in the text's font */
  xHeight: number;
  /** Height the text needs, padding included */
  contentHeight: number;
};

export type CelestialTextEvents = {
  onLines: (e: LinesEvent) => void;
};
