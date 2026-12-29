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


def test_simulation_isolated(tmp_path, capsys):
    daily = tmp_path / "input.csv"
    daily.write_text("date,high,low,close\n")
    page = tmp_path / "report.html"
    assert main(["--simulate", "--daily", str(daily), "-o", str(page)]) == 3
    assert "cannot be paired" in capsys.readouterr().err
    assert not page.exists()


@pytest.mark.parametrize("option", ["--quotes", "--news"])
def test_external_supplement(tmp_path, option, capsys):
    page = tmp_path / "report.html"
    assert main(["--simulate", option, "external.csv", "-o", str(page)]) == 3
    assert "require --bars or --yahoo" in capsys.readouterr().err
    assert not page.exists()


def test_failed_refresh(tmp_path):
    page = tmp_path / "report.html"
    page.write_text("prior successful report")
    bars = tmp_path / "bars.csv"
    bars.write_text("no,prices\n")
    assert main(["--bars", str(bars), "-o", str(page)]) == 3
    assert page.read_text() == "prior successful report"
