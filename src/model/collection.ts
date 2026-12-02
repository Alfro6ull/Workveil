export type CollectionView = 'document' | 'knowledge' | 'workbook' | 'notebook';
export type CollectionLayout = 'chapters' | 'compare' | 'free';
export type Entry =
  | { id: string; kind: 'clip'; snapshotId: string; blockId: string }
  | { id: string; kind: 'note'; text: string };

export interface Collection {
  id: string;
  title: string;
  view: CollectionView;
  layout: CollectionLayout;
  entries: Entry[];
  readingId?: string;
  updatedAt: string;
}
