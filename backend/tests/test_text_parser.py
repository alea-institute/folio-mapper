from app.services.text_parser import parse_text


def test_empty_text():
    result = parse_text("")
    assert result.format == "text_single"
    assert result.total_items == 0
    assert result.items == []


def test_single_line():
    result = parse_text("Contract Law")
    assert result.format == "text_single"
    assert result.total_items == 1
    assert result.items[0].text == "Contract Law"


def test_multi_line():
    text = "Contract Law\nTort Law\nProperty Law"
    result = parse_text(text)
    assert result.format == "text_multi"
    assert result.total_items == 3
    assert result.items[0].text == "Contract Law"
    assert result.items[1].text == "Tort Law"
    assert result.items[2].text == "Property Law"


def test_blank_lines_skipped():
    text = "Contract Law\n\n\nTort Law\n  \nProperty Law"
    result = parse_text(text)
    assert result.total_items == 3


def test_whitespace_trimmed():
    text = "  Contract Law  \n  Tort Law  "
    result = parse_text(text)
    assert result.items[0].text == "Contract Law"
    assert result.items[1].text == "Tort Law"


def test_items_indexed():
    text = "A\nB\nC"
    result = parse_text(text)
    assert [item.index for item in result.items] == [0, 1, 2]


# --- Tab-delimited tests ---


def test_tab_delimited_hierarchical():
    """Excel-paste style: tab-separated columns with blank left cells = hierarchy."""
    text = "Insurance\t\t\n\tFinance\t\n\t\tBorrower\n\t\tLender\n\tHealth\t\nContract Law\t\t\n\tParty A\t"
    result = parse_text(text)
    assert result.format == "hierarchical"
    # All nodes: Insurance, Finance, Borrower, Lender, Health, Contract Law, Party A
    labels = [item.text for item in result.items]
    assert "Insurance" in labels
    assert "Finance" in labels
    assert "Borrower" in labels
    assert "Lender" in labels
    assert "Health" in labels
    assert "Contract Law" in labels
    assert "Party A" in labels
    assert result.total_items == 7
    # Borrower should have ancestry including Insurance > Finance
    borrower = next(item for item in result.items if item.text == "Borrower")
    assert borrower.ancestry == ["Insurance", "Finance"]
    # Insurance is root — no ancestry
    insurance = next(item for item in result.items if item.text == "Insurance")
    assert insurance.ancestry == []


def test_tab_delimited_flat():
    """Tab-delimited data that doesn't form a hierarchy → flat."""
    text = "Name\tAge\tCity\nAlice \\| Bob\t30\tNYC\nCarol | Dan\t25\tLA\nEve\t35\tSF"
    result = parse_text(text)
    # Not hierarchical (all rows have multiple non-empty cells)
    assert result.format == "flat"
    assert result.total_items == 3  # 3 data rows (header detected and removed)
    assert [(item.index, item.text) for item in result.items] == [
        (0, r"Alice \| Bob"),
        (1, "Carol | Dan"),
        (2, "Eve"),
    ]


def test_plain_text_no_tabs():
    """Plain text without tabs should remain unchanged."""
    text = "Contract Law\nTort Law\nProperty Law"
    result = parse_text(text)
    assert result.format == "text_multi"
    assert result.total_items == 3


def test_tab_only_lines_treated_as_blank():
    """Lines with only tabs should be treated as blank."""
    text = "Hello\n\t\t\t\nWorld"
    result = parse_text(text)
    assert result.format == "text_multi"
    assert result.total_items == 2
    assert result.items[0].text == "Hello"
    assert result.items[1].text == "World"


def test_multi_value_row_expanded():
    """When parent and first child are on the same row, both should appear."""
    text = "Insurance Finance\tBorrower\n\tLender\n\tSecured\nContract\tParty A\n\tParty B"
    result = parse_text(text)
    assert result.format == "hierarchical"
    labels = [item.text for item in result.items]
    # Parent nodes must appear
    assert "Insurance Finance" in labels
    assert "Contract" in labels
    # Child nodes must appear (including same-row children)
    assert "Borrower" in labels
    assert "Lender" in labels
    assert "Secured" in labels
    assert "Party A" in labels
    assert "Party B" in labels
    # Total: 2 parents + 5 children = 7
    assert result.total_items == 7
    # Borrower should be a child of Insurance Finance
    borrower = next(item for item in result.items if item.text == "Borrower")
    assert borrower.ancestry == ["Insurance Finance"]


def test_excel_paste_realistic():
    """Realistic Excel paste with parent+child on same row (the reported bug)."""
    text = (
        "Insurance Finance (non-structured)\tBorrower\n"
        "\tLender\n"
        "\tLetter of Credit\n"
        "\tSecured\n"
        "\tUnsecured\n"
        "Real estate finance (non-securitized)\tCommercial\n"
        "\tGreen, Social and Sustainable Finance\n"
        "\tParticipation\n"
        "\tResidential\n"
        "\tWhole loans\n"
        "Islamic Finance\tIslamic finance\n"
        "Latin America\tLatin America\n"
        "Ship Finance\tBorrower\n"
        "\tLeasing\n"
        "\tLender\n"
        "\tLending\n"
        "\tLessee\n"
        "\tLessor\n"
        "\tRestructuring"
    )
    result = parse_text(text)
    assert result.format == "hierarchical"
    labels = [item.text for item in result.items]
    # Parent nodes must appear
    assert "Insurance Finance (non-structured)" in labels
    assert "Real estate finance (non-securitized)" in labels
    assert "Islamic Finance" in labels
    assert "Ship Finance" in labels
    # Child nodes must NOT be dropped
    assert "Borrower" in labels
    assert "Commercial" in labels
    assert "Lender" in labels
    assert "Islamic finance" in labels
    assert "Latin America" in labels
    assert "Leasing" in labels
    assert "Restructuring" in labels
    # Total: 5 parents + 19 children = 24
    assert result.total_items == 24
    # Verify ancestry for "Borrower" under Insurance Finance
    ins_borrower = next(
        item for item in result.items
        if item.text == "Borrower"
        and "Insurance Finance (non-structured)" in item.ancestry
    )
    assert ins_borrower is not None
    # Verify ancestry for "Commercial" under Real estate finance
    commercial = next(item for item in result.items if item.text == "Commercial")
    assert "Real estate finance (non-securitized)" in commercial.ancestry


def test_markdown_flat_table_with_one_data_row():
    result = parse_text("| Category | Notes |\n| --- | --- |\n| Insurance | Coverage |")

    assert result.format == "flat"
    assert result.total_items == 1
    assert [(item.index, item.text) for item in result.items] == [(0, "Insurance")]
    assert result.headers == ["Category", "Notes"]
    assert result.raw_preview == [["Category", "Notes"], ["Insurance", "Coverage"]]


def test_markdown_table_ignores_pipe_containing_preamble():
    text = (
        "Code | meaning appears below.\n"
        "\n"
        "| Category | Notes |\n"
        "| --- | --- |\n"
        "| Insurance | Coverage |"
    )
    result = parse_text(text)

    assert [(item.index, item.text) for item in result.items] == [(0, "Insurance")]
    assert result.total_items == 1
    assert result.headers == ["Category", "Notes"]
    assert result.raw_preview == [["Category", "Notes"], ["Insurance", "Coverage"]]


def test_markdown_hierarchical_table_with_headers():
    text = (
        "| Category | Subcategory |\n"
        "| --- | --- |\n"
        "| Insurance | Finance |\n"
        "| | Health |\n"
        "| | Claims |\n"
        "| Contract | Parties |\n"
        "| | Formation |"
    )
    result = parse_text(text)

    assert result.format == "hierarchical"
    assert result.headers == ["Category", "Subcategory"]
    assert result.total_items == 7
    assert [(item.text, item.ancestry) for item in result.items] == [
        ("Insurance", []),
        ("Finance", ["Insurance"]),
        ("Health", ["Insurance"]),
        ("Claims", ["Insurance"]),
        ("Contract", []),
        ("Parties", ["Contract"]),
        ("Formation", ["Contract"]),
    ]
    assert result.raw_preview == [
        ["Category", "Subcategory"],
        ["Insurance", ""],
        ["", "Finance"],
        ["", "Health"],
        ["", "Claims"],
    ]


def test_markdown_flat_table_with_leading_separator():
    text = "| --- | --- |\n| Insurance | Coverage |\n| Contract | Terms |\n| Property | Title |"
    result = parse_text(text)

    assert result.format == "flat"
    assert [item.text for item in result.items] == ["Insurance", "Contract", "Property"]
    assert result.headers is None
    assert result.raw_preview == [
        ["Insurance", "Coverage"],
        ["Contract", "Terms"],
        ["Property", "Title"],
    ]


def test_markdown_escaped_pipes_in_headers_and_cells():
    text = "\n".join(
        [
            r"  | Category \| Kind | Notes |  ",
            "| :--- | ---: |",
            r"| A \| B | one |",
            r"Other | ends \|",
        ]
    )
    result = parse_text(text)

    assert result.format == "flat"
    assert result.headers == ["Category | Kind", "Notes"]
    assert result.raw_preview == [
        ["Category | Kind", "Notes"],
        ["A | B", "one"],
        ["Other", "ends |"],
    ]
    assert result.total_items == 2
    assert [(item.index, item.text) for item in result.items] == [
        (0, "A | B"),
        (1, "Other"),
    ]


def test_markdown_pipe_escaping_preserves_other_backslashes():
    text = "\n".join(
        [
            "Label | Notes",
            "--- | ---",
            r"Folder\name\\| literal \\\| value",
            "Another | note",
        ]
    )
    result = parse_text(text)

    assert result.format == "flat"
    assert result.headers == ["Label", "Notes"]
    assert result.raw_preview == [
        ["Label", "Notes"],
        [r"Folder\name\\", r"literal \\| value"],
        ["Another", "note"],
    ]
    assert [(item.index, item.text) for item in result.items] == [
        (0, r"Folder\name\\"),
        (1, "Another"),
    ]


def test_markdown_consecutive_pipes_preserve_hierarchy_depth():
    text = "\n".join(
        [
            "| --- | --- | --- |",
            r"| Root \| Group |||",
            "|| Section ||",
            r"||| Leaf \||",
            "|| Sibling ||",
        ]
    )
    result = parse_text(text)

    assert result.format == "hierarchical"
    assert result.total_items == 4
    assert result.headers is None
    assert result.raw_preview == [
        ["Root | Group", "", ""],
        ["", "Section", ""],
        ["", "", "Leaf |"],
        ["", "Sibling", ""],
    ]
    assert [(item.index, item.text, item.ancestry) for item in result.items] == [
        (0, "Root | Group", []),
        (1, "Section", ["Root | Group"]),
        (2, "Leaf |", ["Root | Group", "Section"]),
        (3, "Sibling", ["Root | Group"]),
    ]
    assert result.hierarchy is not None
    (root,) = result.hierarchy
    section, sibling = root.children
    (leaf,) = section.children
    assert [(node.label, node.depth) for node in (root, section, leaf, sibling)] == [
        ("Root | Group", 0),
        ("Section", 1),
        ("Leaf |", 2),
        ("Sibling", 1),
    ]


def test_markdown_like_without_separator():
    """Text with pipes but no separator row should fall back to plain text."""
    text = "this | is | just text\nanother \\| line"
    result = parse_text(text)
    assert result.format == "text_multi"
    assert result.total_items == 2
    assert [(item.index, item.text) for item in result.items] == [
        (0, "this | is | just text"),
        (1, r"another \| line"),
    ]


def test_single_tab_delimited_line():
    """A single tab-delimited line → flat single item via tabular."""
    text = "Contract Law\tSection 5"
    result = parse_text(text)
    # Single row with multiple cells → flat with 1 item
    assert result.total_items == 1
    assert result.items[0].text == "Contract Law"


# --- Rows that earlier versions lost, merged, or mangled ---


def test_later_markdown_table_header_is_not_an_item():
    result = parse_text(
        "| Area | Note |\n|---|---|\n| Contracts | x |\n\n"
        "More areas:\n\n"
        "| Area | Note |\n|---|---|\n| Torts | y |\n| Tax | z |"
    )

    assert [item.text for item in result.items] == ["Contracts", "Torts", "Tax"]
    assert result.headers == ["Area", "Note"]


def test_dash_only_markdown_row_keeps_the_row_above_it():
    result = parse_text("| Area | Note |\n|---|---|\n| Contracts | x |\n| - | - |\n| Torts | y |")

    assert [item.text for item in result.items] == ["Contracts", "Torts"]


def test_markdown_table_with_tabs_is_still_a_table():
    result = parse_text("| Area | Note |\n| --- | --- |\n| Contracts\t| x |\n| Torts | y |")

    assert result.headers == ["Area", "Note"]
    assert [item.text for item in result.items] == ["Contracts", "Torts"]


def test_spreadsheet_paste_keeps_a_multiline_cell_in_one_item():
    result = parse_text('Topic\tCode\n"Tort\nLaw"\t1\n"The ""Rule"" in Shelley"\t2\nTax\t3')

    assert [item.text for item in result.items] == ["Tort\nLaw", 'The "Rule" in Shelley', "Tax"]


def test_ordinary_quotes_in_tabbed_text_stay_in_the_item():
    result = parse_text('Topic\tCode\n"Force majeure"\t1\n"Act of God" clause\t2')

    assert [item.text for item in result.items] == ['"Force majeure"', '"Act of God" clause']


def test_stray_quotes_do_not_merge_the_rows_between_them():
    result = parse_text('Topic\tCode\n"Act of God\t1\nTorts\t2\nTax"\t3\nWills\t4')

    assert [item.text for item in result.items] == ['"Act of God', "Torts", 'Tax"', "Wills"]


def test_numbered_list_paste_keeps_the_text_not_the_numbers():
    result = parse_text("1.\tContracts\n2.\tTorts\n3.\tTax")

    assert [item.text for item in result.items] == ["Contracts", "Torts", "Tax"]
    assert result.headers is None


def test_nested_list_paste_keeps_its_hierarchy():
    result = parse_text("1.\tLitigation\n\ta.\tTorts\n\tb.\tContracts\n\t\ti.\tLeases")

    assert [(item.text, item.ancestry) for item in result.items] == [
        ("Litigation", []),
        ("Torts", ["Litigation"]),
        ("Contracts", ["Litigation"]),
        ("Leases", ["Litigation", "Contracts"]),
    ]


def test_marker_like_cells_stay_when_other_rows_have_none():
    result = parse_text("A.\tfirst\nTorts\tsecond\nTax\tthird\nWills\tfourth")

    assert result.headers == ["A.", "first"]
    assert [item.text for item in result.items] == ["Torts", "Tax", "Wills"]
