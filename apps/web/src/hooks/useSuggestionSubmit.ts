import { useState, useCallback } from 'react';
import { generateIssueTitle, generateIssueBody, newIssueLink, buildGitHubHeaders } from '@folio-mapper/core';
import type { SubmissionMetadata } from '@folio-mapper/core';
import { useMappingStore } from '../store/mapping-store';
import { useLLMStore } from '../store/llm-store';

const ALEA_REPO_OWNER = 'alea-institute';
const ALEA_REPO_NAME = 'FOLIO';
const REPOSITORY_URL = `https://github.com/${ALEA_REPO_OWNER}/${ALEA_REPO_NAME}`;

export function useSuggestionSubmit() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionResult, setSubmissionResult] = useState<{ url: string; number: number } | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [showSubmissionModal, setShowSubmissionModal] = useState(false);

  const buildMetadata = useCallback((): SubmissionMetadata => {
    const mapping = useMappingStore.getState();
    const llm = useLLMStore.getState();
    const activeConfig = llm.configs[llm.activeProvider];

    // Count items with no selections as "no match"
    const noMatchCount = Object.entries(mapping.nodeStatuses).filter(
      ([idx]) => (mapping.selections[Number(idx)]?.length ?? 0) === 0,
    ).length;

    return {
      mapper_version: '0.1.0',
      folio_version: mapping.folioStatus.concept_count
        ? `${mapping.folioStatus.concept_count} concepts`
        : 'unknown',
      total_nodes: mapping.totalItems,
      no_match_count: noMatchCount,
      provider: llm.activeProvider,
      model: activeConfig?.model ?? null,
    };
  }, []);

  const getIssueContent = useCallback(() => {
    const queue = useMappingStore.getState().suggestionQueue;
    const metadata = buildMetadata();
    return {
      title: generateIssueTitle(queue),
      body: generateIssueBody(queue, metadata),
    };
  }, [buildMetadata]);

  const handleCopyAndOpen = useCallback(async () => {
    const { title, body } = getIssueContent();
    let copied = true;
    try {
      await navigator.clipboard.writeText(body);
    } catch {
      copied = false; // Browsers offer the clipboard only on HTTPS and localhost.
    }
    const { url, isComplete } = newIssueLink(
      REPOSITORY_URL,
      title,
      body,
      'Paste the text from FOLIO Mapper here.',
    );
    if (isComplete) setPasteNotice(null);
    else if (copied) setPasteNotice('This text is too long for a link. Paste it into the GitHub page.');
    else {
      setPasteNotice(
        'This text is too long for a link, and the browser blocked the copy. Copy it from Preview, then paste it into the GitHub page.',
      );
    }
    window.open(url, '_blank');
  }, [getIssueContent]);

  const handleSubmitWithToken = useCallback(async (pat: string) => {
    setIsSubmitting(true);
    setSubmissionError(null);
    setSubmissionResult(null);

    const { title, body } = getIssueContent();

    try {
      const response = await fetch('/api/github/submit-issue', {
        method: 'POST',
        headers: buildGitHubHeaders(pat),
        body: JSON.stringify({
          owner: ALEA_REPO_OWNER,
          repo: ALEA_REPO_NAME,
          title,
          body,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({ detail: 'Request failed' }));
        throw new Error(data.detail || `HTTP ${response.status}`);
      }

      const data = await response.json();
      setSubmissionResult({ url: data.url, number: data.number });
    } catch (err) {
      setSubmissionError(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setIsSubmitting(false);
    }
  }, [getIssueContent]);

  const resetSubmission = useCallback(() => {
    setSubmissionResult(null);
    setSubmissionError(null);
    setPasteNotice(null);
  }, []);

  return {
    showSubmissionModal,
    setShowSubmissionModal,
    isSubmitting,
    submissionResult,
    submissionError,
    pasteNotice,
    getIssueContent,
    handleCopyAndOpen,
    handleSubmitWithToken,
    resetSubmission,
  };
}
