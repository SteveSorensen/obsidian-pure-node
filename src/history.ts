import { MindMapDocument } from "./types";

export class HistoryStack {
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private readonly maxEntries: number;

  constructor(maxEntries = 60) {
    this.maxEntries = maxEntries;
  }

  public clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  public push(doc: MindMapDocument): void {
    const serialized = JSON.stringify(doc);
    if (this.undoStack.length > 0 && this.undoStack[this.undoStack.length - 1] === serialized) {
      return;
    }
    this.undoStack.push(serialized);
    if (this.undoStack.length > this.maxEntries) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public undo(current: MindMapDocument): MindMapDocument | null {
    const prev = this.undoStack.pop();
    if (!prev) return null;
    this.redoStack.push(JSON.stringify(current));
    return JSON.parse(prev) as MindMapDocument;
  }

  public redo(current: MindMapDocument): MindMapDocument | null {
    const next = this.redoStack.pop();
    if (!next) return null;
    this.undoStack.push(JSON.stringify(current));
    return JSON.parse(next) as MindMapDocument;
  }
}
