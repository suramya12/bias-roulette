import pytest

from bias_companion.names import fold, safe_name, video_id

ID = "SkVqJ1SGeL0"


@pytest.mark.parametrize("text", [
    ID, f"https://www.youtube.com/watch?v={ID}&t=4", f"https://youtu.be/{ID}?si=x", f"http://music.youtube.com/watch?v={ID}",
    f"https://www.youtube.com/shorts/{ID}", f" https://m.youtube.com/watch?list=PL1&v={ID} ",
])
def test_reads_youtube_links(text):
    assert video_id(text) == ID


@pytest.mark.parametrize("text", [
    "", "short", f"https://evil-youtube.com/watch?v={ID}", f"https://youtube.com.attacker.io/watch?v={ID}",
    f"https://user@169.254.169.254/watch?v={ID}", f"file:///watch?v={ID}", f"https://www.youtube.com/watch?v={ID}x",
    "https://www.youtube.com/playlist?list=PL1", "https://[broken", "--exec=calc",
])
def test_refuses_everything_else(text):
    assert video_id(text) is None


@pytest.mark.parametrize("text, name", [
    ("AC/DC - Back: In?", "AC-DC - Back - In"), ("..\\..\\x", "-..-x"), ("CON", "_CON"), ("nul.txt", "_nul.txt"),
    ("방탄소년단 - 봄날", "방탄소년단 - 봄날"), ("a\u202eb\x00c\n d ", "abc d"), ("...", "_"), ("x" * 300, "x" * 120),
])
def test_file_names_are_safe(text, name):
    assert safe_name(text) == name


def test_long_names_fit_where_letters_are_counted_in_bytes():
    name = safe_name("봄" * 200)
    assert set(name) == {"봄"} and len(f"{name} [{ID}] 99.jpeg".encode()) <= 255


def test_search_ignores_case_and_accents():
    assert fold("BEYONCÉ Straße") == "beyonce strasse"
    assert fold("봄날") == "봄날" and fold(None) == ""
