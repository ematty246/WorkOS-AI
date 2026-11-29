/**
 * Small working memory that lets follow-up commands resolve references such as
 * "that customer", "his latest job" or "the second item". It holds only record
 * ids, display names and step notes, never contact details or credentials, and
 * is cleared on logout, organization change and "Clear conversation".
 */

export interface RecordMention {
  table: string;
  id: string;
  name: string;
  at: number;
}

export interface WorkflowNote {
  text: string;
  at: number;
}

let mentions: RecordMention[] = [];
let notes: WorkflowNote[] = [];

export function mention(table: string, id: string, name: string | null) {
  if (!id) return;
  mentions = [
    { table, id, name: (name ?? id).slice(0, 80), at: Date.now() },
    ...mentions.filter((m) => !(m.table === table && m.id === id)),
  ].slice(0, 10);
}

export function note(text: string) {
  notes = [...notes, { text: text.slice(0, 400), at: Date.now() }].slice(-8);
}

export function recentMentions() {
  return mentions;
}
export function workflowNotes() {
  return notes;
}
export function clearWorkflow() {
  mentions = [];
  notes = [];
}
