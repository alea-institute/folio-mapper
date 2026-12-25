import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ConfirmationScreen } from './ConfirmationScreen';
import type { ParseResult } from '@folio-mapper/core';

const flatResult: ParseResult = {
  format: 'flat',
  items: [
    { text: 'Contract Law', index: 0, ancestry: [] },
    { text: 'Tort Law', index: 1, ancestry: [] },
  ],
  hierarchy: null,
  total_items: 2,
  headers: null,
  source_filename: 'test.csv',
  raw_preview: null,
};

const hierarchicalResult: ParseResult = {
  format: 'hierarchical',
  items: [{ text: 'Securities', index: 0, ancestry: ['Litigation', 'Class Action'] }],
  hierarchy: [
    {
      label: 'Litigation',
      depth: 0,
      children: [
        {
          label: 'Class Action',
          depth: 1,
          children: [{ label: 'Securities', depth: 2, children: [] }],
        },
      ],
    },
  ],
  total_items: 1,
  headers: null,
  source_filename: 'hierarchical.csv',
  raw_preview: null,
};

describe('ConfirmationScreen', () => {
  it('renders flat result as numbered list', () => {
    render(
      <ConfirmationScreen
        result={flatResult}
        onEdit={() => {}}
        onContinue={() => {}}
        onTreatAsFlat={() => {}}
      />,
    );
    expect(screen.getByText('Contract Law')).toBeInTheDocument();
    expect(screen.getByText('Tort Law')).toBeInTheDocument();
    expect(screen.getByText('Source: test.csv')).toBeInTheDocument();
  });

  it('renders hierarchical result as tree', () => {
    render(
      <ConfirmationScreen
        result={hierarchicalResult}
        onEdit={() => {}}
        onContinue={() => {}}
        onTreatAsFlat={() => {}}
      />,
    );
    expect(screen.getByText('Litigation')).toBeInTheDocument();
    expect(screen.getByText('Class Action')).toBeInTheDocument();
    expect(screen.getByText('Securities')).toBeInTheDocument();
    expect(screen.getByText('Treat as flat list instead')).toBeInTheDocument();
  });

  it('calls onEdit when Edit button clicked', () => {
    const onEdit = vi.fn();
    render(
      <ConfirmationScreen
        result={flatResult}
        onEdit={onEdit}
        onContinue={() => {}}
        onTreatAsFlat={() => {}}
      />,
    );
    fireEvent.click(screen.getByText('Edit'));
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('calls onContinue when Continue button clicked', () => {
    const onContinue = vi.fn();
    render(
      <ConfirmationScreen
        result={flatResult}
        onEdit={() => {}}
        onContinue={onContinue}
        onTreatAsFlat={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(onContinue).toHaveBeenCalledOnce();
  });

  const show = (props: Partial<Parameters<typeof ConfirmationScreen>[0]>) =>
    render(
      <ConfirmationScreen
        result={flatResult}
        onEdit={() => {}}
        onContinue={() => {}}
        onTreatAsFlat={() => {}}
        {...props}
      />,
    );

  it('names the row it read as column names and can include it', () => {
    const onIncludeHeaderRow = vi.fn();
    show({ result: { ...flatResult, headers: ['Agency Law', 'Code'] }, onIncludeHeaderRow });
    expect(screen.getByText('Agency Law, Code')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Include it as an item' }));
    expect(onIncludeHeaderRow).toHaveBeenCalledOnce();
  });

  it('explains how to keep the first row of a hierarchy', () => {
    show({ result: { ...hierarchicalResult, headers: ['Area', 'Topic'] }, onIncludeHeaderRow: vi.fn() });
    expect(screen.getByText('Area, Topic')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Include it as an item' })).toBeNull();
  });

  it('leads back to an existing review of the same items', () => {
    const onResumeReview = vi.fn();
    const onContinue = vi.fn();
    show({ existingReview: 'same-items', onResumeReview, onContinue });
    fireEvent.click(screen.getByRole('button', { name: /back to review/i }));
    expect(onResumeReview).toHaveBeenCalledOnce();
    expect(onContinue).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Search again' }));
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it('warns before other items replace a review', () => {
    show({ existingReview: 'other-items', onResumeReview: vi.fn() });
    expect(screen.getByRole('status')).toHaveTextContent('replaces your current review');
    expect(screen.queryByRole('button', { name: /back to review/i })).toBeNull();
  });
});
