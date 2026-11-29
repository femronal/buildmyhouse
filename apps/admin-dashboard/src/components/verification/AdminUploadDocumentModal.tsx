'use client';

import { useState } from 'react';

const SOURCES = ['Received by email', 'Received on WhatsApp', 'Handed over in person', 'Other'] as const;

export default function AdminUploadDocumentModal({
  gcName,
  docTitle,
  replacing,
  pending,
  error,
  onClose,
  onUpload,
}: {
  gcName: string;
  docTitle: string;
  replacing: boolean;
  pending: boolean;
  error?: string;
  onClose: () => void;
  onUpload: (input: { file: File; uploadSource: string; uploadSourceNote?: string; receivedOn?: string }) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preset, setPreset] = useState('');
  const [other, setOther] = useState('');
  const [note, setNote] = useState('');
  const [receivedOn, setReceivedOn] = useState('');
  const source = preset === 'Other' ? other.trim() : preset;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form
        className="w-full max-w-lg rounded-xl bg-white p-5 shadow"
        onSubmit={(event) => {
          event.preventDefault();
          if (!file || !source || pending) return;
          onUpload({
            file,
            uploadSource: source,
            uploadSourceNote: note.trim() || undefined,
            receivedOn: receivedOn || undefined,
          });
        }}
      >
        <h2 className="text-lg font-semibold">Upload {docTitle} for {gcName}</h2>
        {replacing ? (
          <p className="mt-2 text-sm text-gray-600">This replaces the current file. The old file is kept in history and its check result is cleared.</p>
        ) : null}
        <label className="mt-4 block text-sm">
          File
          <input
            className="mt-1 block w-full text-sm"
            type="file"
            accept="image/*,.heic,.heif,.pdf,.doc,.docx,application/pdf"
            onChange={(event) => setFile(event.target.files?.[0] || null)}
          />
        </label>
        <label className="mt-3 block text-sm">
          Where did this file come from?
          <select className="mt-1 block w-full rounded-lg border px-3 py-2" value={preset} onChange={(event) => setPreset(event.target.value)}>
            <option value="">Choose one</option>
            {SOURCES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        {preset === 'Other' ? (
          <label className="mt-3 block text-sm">
            Say where it came from
            <input className="mt-1 block w-full rounded-lg border px-3 py-2" value={other} maxLength={120} onChange={(event) => setOther(event.target.value)} />
          </label>
        ) : null}
        <label className="mt-3 block text-sm">
          Note
          <textarea className="mt-1 block min-h-20 w-full rounded-lg border px-3 py-2" maxLength={500} value={note} placeholder="Reply to the 26 Nov reminder, inspect@" onChange={(event) => setNote(event.target.value)} />
        </label>
        <label className="mt-3 block text-sm">
          Date we received it
          <input className="mt-1 block w-full rounded-lg border px-3 py-2" type="date" max={today} value={receivedOn} onChange={(event) => setReceivedOn(event.target.value)} />
        </label>
        {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="min-h-11 rounded-lg border px-4 py-2 text-sm" onClick={onClose}>Cancel</button>
          <button type="submit" className="min-h-11 rounded-lg bg-black px-4 py-2 text-sm text-white disabled:opacity-40" disabled={!file || !source || pending}>
            {pending ? 'Uploading' : 'Upload'}
          </button>
        </div>
      </form>
    </div>
  );
}
