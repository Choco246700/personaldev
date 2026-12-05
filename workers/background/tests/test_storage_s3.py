"""S3-compatible storage, against moto's in-memory S3."""

import os

import boto3
import pytest
from moto import mock_aws

from lifepilot_documents.sealed import (
    DiskStore,
    MissingFile,
    S3Store,
    Storage,
    store_from_env,
)
from lifepilot_worker import storage_copy

KEY = os.urandom(32)
BUCKET = "lifepilot-test"


@pytest.fixture
def s3():
    with mock_aws():
        client = boto3.client("s3", region_name="us-east-1", aws_access_key_id="x", aws_secret_access_key="y")
        client.create_bucket(Bucket=BUCKET)
        yield client


def test_sealed_round_trip_through_a_bucket(s3):
    storage = Storage(S3Store("", BUCKET, "", "", client=s3), KEY)
    storage.put("user1/doc1", b"lease text")
    raw = s3.get_object(Bucket=BUCKET, Key="user1/doc1")["Body"].read()
    assert raw[:4] == b"LPE1" and b"lease text" not in raw, "only ciphertext reaches the provider"
    assert storage.get("user1/doc1") == b"lease text"
    storage.remove("user1/doc1")
    with pytest.raises(MissingFile):
        storage.get("user1/doc1")
    storage.remove("user1/doc1")  # deleting twice is fine


def test_sizes_and_missing_files(s3):
    store = S3Store("", BUCKET, "", "", client=s3)
    assert store.size("user1/none") is None
    store.write("user1/a", b"12345")
    assert store.size("user1/a") == 5


def test_store_from_env_follows_the_same_rules_as_the_web_app(tmp_path):
    assert isinstance(store_from_env({"STORAGE_DIR": str(tmp_path)}), DiskStore)
    s3_env = {"S3_ENDPOINT": "http://localhost:9000", "S3_BUCKET": "b", "S3_ACCESS_KEY_ID": "k", "S3_SECRET_ACCESS_KEY": "s"}
    assert isinstance(store_from_env(s3_env), S3Store), "a bucket alone switches to S3"
    assert isinstance(store_from_env({**s3_env, "STORAGE_DRIVER": "disk", "STORAGE_DIR": str(tmp_path)}), DiskStore)
    with pytest.raises(SystemExit, match="S3_BUCKET"):
        store_from_env({"STORAGE_DRIVER": "s3", "S3_ENDPOINT": "x"})
    with pytest.raises(SystemExit, match="disk"):
        store_from_env({"STORAGE_DRIVER": "ftp"})


def test_copying_from_disk_to_a_bucket_is_exact_and_repeatable(s3, tmp_path, monkeypatch, capsys):
    disk = Storage(DiskStore(str(tmp_path)), KEY)
    disk.put("user1/doc1", b"one")
    disk.put("user1/doc1.thumb", b"thumb")
    disk.put("user2/doc9", b"two")
    (tmp_path / "user2" / "doc9.abc.tmp").write_bytes(b"half-written")

    monkeypatch.setattr("lifepilot_documents.sealed.S3Store.__init__",
                        lambda self, *a, **k: (setattr(self, "client", s3), setattr(self, "bucket", BUCKET), None)[-1])
    monkeypatch.setenv("STORAGE_DIR", str(tmp_path))
    for k, v in {"S3_ENDPOINT": "http://x", "S3_BUCKET": BUCKET, "S3_ACCESS_KEY_ID": "k", "S3_SECRET_ACCESS_KEY": "s"}.items():
        monkeypatch.setenv(k, v)

    storage_copy.main()
    assert "3 copied, 0 already there" in capsys.readouterr().out
    bucket = Storage(S3Store("", BUCKET, "", "", client=s3), KEY)
    assert bucket.get("user1/doc1") == b"one" and bucket.get("user2/doc9") == b"two"
    assert bucket.store.size("user2/doc9.abc.tmp") is None, "temp files aren't copied"

    storage_copy.main()
    assert "0 copied, 3 already there" in capsys.readouterr().out
