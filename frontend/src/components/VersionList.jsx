import React from 'react';

// P6/P7: versões guardadas de um pedido, da mais recente para a mais antiga
export default function VersionList({ versions }) {
  if (!versions.length) return <p className="text-xs text-slate-500 py-4">No versions to show.</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {versions.map((version, index) => (
        <li key={version.number} className="py-3 text-sm">
          <div className="flex items-center justify-between gap-4">
            <span className="font-semibold text-slate-900">
              v{version.number}
              {index === 0 ? ' · current' : ''}
            </span>
            <span className="text-xs text-slate-500">
              {new Date(version.saved_at).toLocaleDateString('en-GB')}
              {version.author_name ? ` · ${version.author_name}` : ''}
            </span>
          </div>
          <p className="text-slate-600">{version.summary}</p>
          <details className="mt-1 text-xs text-slate-500">
            <summary className="cursor-pointer">Show content</summary>
            <p className="mt-1 font-medium text-slate-700">{version.title}</p>
            <p className="whitespace-pre-line">{version.description}</p>
            {version.tags && <p>Tags: {version.tags}</p>}
          </details>
        </li>
      ))}
    </ul>
  );
}
