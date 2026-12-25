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

  describe('item column', () => {
    const table: ParseResult = { ...flatResult, columns: ['ID', 'Name'], label_column: 1 };
    const noop = () => {};
    const actions = { onEdit: noop, onContinue: noop, onTreatAsFlat: noop };

    it('names the column in use and offers the others', () => {
      const onChooseColumn = vi.fn();
      render(<ConfirmationScreen result={table} {...actions} onChooseColumn={onChooseColumn} />);
      const select = screen.getByLabelText('Items come from');
      expect(select).toHaveValue('1');
      fireEvent.change(select, { target: { value: '0' } });
      expect(onChooseColumn).toHaveBeenCalledWith(0);
    });

    it('says that an outline uses every column', () => {
      render(
        <ConfirmationScreen
          result={{ ...hierarchicalResult, columns: ['Area', 'Topic'] }}
          {...actions}
          onChooseColumn={noop}
        />,
      );
      expect(screen.getByRole('option', { name: 'All columns' })).toBeInTheDocument();
    });

    it('explains why the choice is locked once the source is gone', () => {
      render(<ConfirmationScreen result={table} {...actions} />);
      expect(screen.getByLabelText('Items come from')).toBeDisabled();
      expect(screen.getByText(/load the list again/)).toBeInTheDocument();
    });

    it('locks every action while another column is read', () => {
      render(
        <ConfirmationScreen
          result={{ ...table, headers: ['ID', 'Name'] }}
          {...actions}
          onIncludeHeaderRow={noop}
          onChooseColumn={noop}
          existingReview="same-items"
          onResumeReview={noop}
          isLoading
        />,
      );
      expect(screen.getByLabelText('Items come from')).toBeDisabled();
      const buttons = screen.getAllByRole('button');
      expect(buttons).toHaveLength(4);
      buttons.forEach((button) => expect(button).toBeDisabled());
    });

    it('stays away from a one-column list', () => {
      render(<ConfirmationScreen result={flatResult} {...actions} onChooseColumn={noop} />);
      expect(screen.queryByLabelText('Items come from')).toBeNull();
    });

    it('shows why a column could not be read', () => {
      render(<ConfirmationScreen result={table} {...actions} error="The table has no items in column 3." />);
      expect(screen.getByRole('alert')).toHaveTextContent('no items in column 3');
    });
  });

  describe('sheets of a workbook', () => {
    const noop = () => {};
    const actions = { onEdit: noop, onContinue: noop, onTreatAsFlat: noop };
    const book = { ...flatResult, sheets: ['Read me', 'Practices'], sheet: 'Read me' };

    it('offers each sheet as a button and reads the chosen one', () => {
      const onChooseSheet = vi.fn();
      render(<ConfirmationScreen result={book} {...actions} onChooseSheet={onChooseSheet} />);
      expect(screen.getByRole('button', { name: 'Read me' })).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Read me' }));
      expect(onChooseSheet).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Practices' }));
      expect(onChooseSheet).toHaveBeenCalledWith('Practices');
    });

    it('explains why the choice is locked once the file is gone', () => {
      render(<ConfirmationScreen result={book} {...actions} />);
      expect(screen.getByRole('button', { name: 'Practices' })).toBeDisabled();
      expect(screen.getByText(/load the file again/)).toBeInTheDocument();
    });
  });

  it('names the title and the hidden columns that it left out', () => {
    const noop = () => {};
    render(
      <ConfirmationScreen
        result={{ ...flatResult, hidden_columns: ['ID', 'Old name'], title: 'Practice Areas 2026' }}
        onEdit={noop}
        onContinue={noop}
        onTreatAsFlat={noop}
      />,
    );
    expect(screen.getByText(/We left out hidden columns/)).toHaveTextContent('ID, Old name');
    expect(screen.getByText(/We left out the title/)).toHaveTextContent('Practice Areas 2026');
  });

  it('lets the user include the title, which can be the first item', () => {
    const noop = () => {};
    const onIncludeTitle = vi.fn();
    const show = (title_is_item: boolean) => (
      <ConfirmationScreen
        result={{ ...flatResult, title: 'Litigation', title_is_item }}
        onEdit={noop}
        onContinue={noop}
        onTreatAsFlat={noop}
        onIncludeTitle={onIncludeTitle}
      />
    );
    const { rerender } = render(show(false));
    fireEvent.click(screen.getByRole('button', { name: 'Include title as an item' }));
    expect(onIncludeTitle).toHaveBeenCalledOnce();
    rerender(show(true));
    expect(screen.queryByText(/We left out the title/)).toBeNull();
  });
});
