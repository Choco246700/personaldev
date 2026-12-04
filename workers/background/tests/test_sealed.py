import os

import pytest
from cryptography.exceptions import InvalidTag

from lifepilot_documents.sealed import DiskStore, Storage, seal, unseal

KEY = os.urandom(32)


def test_round_trip_and_layout():
    sealed = seal(b"lease text", "user1/doc1", KEY)
    assert sealed[:5] == b"LPE1\x01"
    assert len(sealed) == 5 + 12 + len(b"lease text") + 16
    assert unseal(sealed, "user1/doc1", KEY) == b"lease text"


def test_a_file_moved_to_another_path_or_tampered_with_does_not_open():
    sealed = seal(b"secret", "user1/doc1", KEY)
    with pytest.raises(InvalidTag):
        unseal(sealed, "user2/doc1", KEY)
    tampered = bytearray(sealed)
    tampered[20] ^= 1
    with pytest.raises(InvalidTag):
        unseal(bytes(tampered), "user1/doc1", KEY)


def test_storage_rejects_paths_outside_its_folder(tmp_path):
    s = Storage(DiskStore(str(tmp_path)), KEY)
    s.put("user1/doc1.thumb", b"img")
    assert s.get("user1/doc1.thumb") == b"img"
    assert (tmp_path / "user1" / "doc1.thumb").read_bytes()[:4] == b"LPE1"
    for bad in ["../etc/passwd", "user1/../../x", "/abs/path", "user1/doc1.pdf"]:
        with pytest.raises(ValueError):
            s.put(bad, b"x")
