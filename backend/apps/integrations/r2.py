import uuid
from dataclasses import dataclass
from django.conf import settings

from apps.common.exceptions import DomainError

ALLOWED_IMAGE_MIME_TYPES = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
}


@dataclass
class PresignedUpload:
    storage_key: str
    upload_url: str
    public_url: str
    expires_in: int = 300


class R2StorageService:
    """Cloudflare R2 S3-compatible presigned upload & object management."""

    @property
    def bucket(self) -> str:
        return getattr(settings, 'R2_BUCKET_NAME', 'wholesale-product-images')

    @property
    def endpoint_url(self) -> str:
        return getattr(settings, 'R2_ENDPOINT_URL', '')

    @property
    def public_base_url(self) -> str:
        return getattr(settings, 'R2_PUBLIC_BASE_URL', '')

    @property
    def access_key(self) -> str:
        return getattr(settings, 'R2_ACCESS_KEY_ID', '')

    @property
    def secret_key(self) -> str:
        return getattr(settings, 'R2_SECRET_ACCESS_KEY', '')

    @property
    def is_configured(self) -> bool:
        return bool(self.endpoint_url and self.access_key and self.secret_key and self.bucket)

    def _client(self):
        import boto3
        from botocore.config import Config

        return boto3.client(
            's3',
            endpoint_url=self.endpoint_url,
            aws_access_key_id=self.access_key,
            aws_secret_access_key=self.secret_key,
            config=Config(signature_version='s3v4'),
            region_name='auto',
        )

    def validate_image_metadata(self, mime_type: str, file_size_bytes: int, max_kb: int = 5120) -> str:
        if mime_type not in ALLOWED_IMAGE_MIME_TYPES:
            raise DomainError(f'Unsupported image content type: {mime_type}. Allowed: JPEG, PNG, WebP.')
        if file_size_bytes <= 0 or file_size_bytes > max_kb * 1024:
            raise DomainError(f'Image size must be between 1 byte and {max_kb} KB.')
        return ALLOWED_IMAGE_MIME_TYPES[mime_type]

    def build_key(self, org_id, product_id, ext: str) -> str:
        return f'org/{org_id}/products/{product_id}/{uuid.uuid4().hex}.{ext}'

    def public_url_for(self, key: str) -> str:
        if self.public_base_url:
            return f"{self.public_base_url.rstrip('/')}/{key}"
        if self.endpoint_url:
            return f"{self.endpoint_url.rstrip('/')}/{self.bucket}/{key}"
        return f'https://mock-r2.local/{self.bucket}/{key}'

    def create_presigned_upload(
        self,
        *,
        org_id,
        product_id,
        mime_type: str,
        file_size_bytes: int,
        max_kb: int = 5120,
        expires_in: int = 300,
    ) -> PresignedUpload:
        ext = self.validate_image_metadata(mime_type, file_size_bytes, max_kb=max_kb)
        key = self.build_key(org_id, product_id, ext)
        public_url = self.public_url_for(key)

        if not self.is_configured:
            # Safe mock URL when R2 credentials are not set (dev/unit tests)
            return PresignedUpload(
                storage_key=key,
                upload_url=f'https://mock-r2-upload.local/{self.bucket}/{key}?presigned=1',
                public_url=public_url,
                expires_in=expires_in,
            )

        client = self._client()
        upload_url = client.generate_presigned_url(
            ClientMethod='put_object',
            Params={
                'Bucket': self.bucket,
                'Key': key,
                'ContentType': mime_type,
            },
            ExpiresIn=expires_in,
        )
        return PresignedUpload(
            storage_key=key,
            upload_url=upload_url,
            public_url=public_url,
            expires_in=expires_in,
        )

    def delete_object(self, storage_key: str) -> None:
        if not self.is_configured or not storage_key:
            return
        client = self._client()
        client.delete_object(Bucket=self.bucket, Key=storage_key)


r2_storage = R2StorageService()
