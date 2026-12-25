import { useState, useCallback } from 'react';
import type { ExportConcept, ExportOptions, ExportPreviewRow, ExportRow, ExportTreeData } from '@folio-mapper/core';
import { EXPORT_FORMATS, fetchExport, fetchExportPreview, fetchExportTreeData } from '@folio-mapper/core';
import { useInputStore } from '../store/input-store';
import { useMappingStore } from '../store/mapping-store';
import { buildInputHierarchy } from '../lib/input-hierarchy';

function buildExportRows(): ExportRow[] {
  const mapping = useMappingStore.getState();
  const input = useInputStore.getState();
  if (!mapping.mappingResponse) return [];

  const rows: ExportRow[] = [];
  const { items } = mapping.mappingResponse;
  const parseItems = input.parseResult?.items ?? [];
  for (let index = 0; index < Math.max(items.length, parseItems.length); index++) {
    const item = items[index];
    if (!item) {
      // No results yet. The row still belongs in the export, without a mapping.
      if (parseItems[index]) {
        rows.push({
          item_index: index,
          source_text: parseItems[index].text,
          ancestry: parseItems[index].ancestry || [],
          selected_concepts: [],
          note: mapping.notes[index] || null,
          status: mapping.nodeStatuses[index] || 'pending',
        });
      }
      continue;
    }
    const selectedHashes = mapping.selections[item.item_index] || [];
    const parseItem = input.parseResult?.items[item.item_index];

    const selectedConcepts: ExportConcept[] = [];
    for (const group of item.branch_groups) {
      for (const candidate of group.candidates) {
        if (selectedHashes.includes(candidate.iri_hash)) {
          selectedConcepts.push({
            label: candidate.label,
            iri: candidate.iri,
            iri_hash: candidate.iri_hash,
            branch: candidate.branch,
            score: candidate.score,
            definition: candidate.definition,
            translations: {},
          });
        }
      }
    }

    rows.push({
      item_index: item.item_index,
      source_text: item.item_text,
      ancestry: parseItem?.ancestry || [],
      selected_concepts: selectedConcepts,
      note: mapping.notes[item.item_index] || null,
      status: mapping.nodeStatuses[item.item_index] || 'pending',
    });
  }
  return rows;
}

export function useExport() {
  const [isExporting, setIsExporting] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);

  const handleExport = useCallback(async (options: ExportOptions) => {
    setIsExporting(true);
    try {
      const rows = buildExportRows();
      const input = useInputStore.getState();
      const inputHierarchy = buildInputHierarchy(input.parseResult);
      const blob = await fetchExport({
        rows,
        options,
        source_file: input.parseResult?.source_filename ?? null,
        session_created: null,
        input_hierarchy: inputHierarchy,
      });

      const format = EXPORT_FORMATS.find((f) => f.value === options.format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `folio-mappings${format?.extension || '.txt'}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
    }
  }, []);

  const handlePreview = useCallback(async (options: ExportOptions): Promise<ExportPreviewRow[]> => {
    const rows = buildExportRows();
    const input = useInputStore.getState();
    const inputHierarchy = buildInputHierarchy(input.parseResult);
    return fetchExportPreview({
      rows,
      options,
      source_file: input.parseResult?.source_filename ?? null,
      session_created: null,
      input_hierarchy: inputHierarchy,
    });
  }, []);

  const handleFetchTreeData = useCallback(async (options: ExportOptions): Promise<ExportTreeData> => {
    const rows = buildExportRows();
    const input = useInputStore.getState();
    const inputHierarchy = buildInputHierarchy(input.parseResult);
    return fetchExportTreeData({
      rows,
      options,
      source_file: input.parseResult?.source_filename ?? null,
      session_created: null,
      input_hierarchy: inputHierarchy,
    });
  }, []);

  return { showExportModal, setShowExportModal, handleExport, handlePreview, handleFetchTreeData, isExporting };
}
