export interface Inline {
  text: string;
  href?: string;
  format?: 'strong' | 'em' | 'code';
}

export interface TableCell {
  text: string;
  inline?: Inline[];
  header: boolean;
  rowspan: number;
  colspan: number;
}

export interface Block {
  id: string;
  kind: 'heading' | 'text' | 'list' | 'quote' | 'code' | 'table' | 'attachment' | 'reply' | 'subtitle';
  text: string;
  anchor: { fragment?: string; quote: string };
  inline?: Inline[];
  level?: number;
  ordered?: boolean;
  items?: Inline[][];
  rows?: TableCell[][];
  imageUrl?: string;
  author?: string;
  time?: string;
  floor?: string;
  replyTo?: string;
  startSeconds?: number;
  endSeconds?: number;
  trackLabel?: string;
  videoId?: string;
  videoIndex?: number;
  trackIndex?: number;
}

export interface Snapshot {
  id: string;
  version: 1;
  title: string;
  url: string;
  capturedAt: string;
  kind: 'handbook' | 'discussion' | 'transcript';
  mediaNotice?: string;
  blocks: Block[];
}
