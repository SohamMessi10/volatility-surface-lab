"""Offline research delivery and command-line input boundaries."""

import pytest

from volsurface.stat_arb import main


@pytest.mark.parametrize(
    "args", [["--quotes", "book.csv"], ["--news", "news.csv"], ["--include-demo"]]
)
def test_empty_inputs(tmp_path, args, capsys):
    page = tmp_path / "report.html"
    assert main([*args, "-o", str(page)]) == 3
    assert "empty mode" in capsys.readouterr().err
    assert not page.exists()
