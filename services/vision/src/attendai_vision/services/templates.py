import uuid
from datetime import datetime

import numpy as np
from sqlalchemy import delete, func, select

from attendai_vision.recognition.provider import Template
from attendai_vision.security.crypto import FieldCipher
from attendai_vision.storage.db import Database
from attendai_vision.storage.models import BiometricTemplate


def _aad(row_id: str, student_id: str, model_id: str, version: int) -> str:
    return f"biometric_template:{row_id}:{student_id}:{model_id}:{version}"


class TemplateStore:
    def __init__(self, db: Database, cipher: FieldCipher) -> None:
        self._db = db
        self._cipher = cipher

    def replace(self, student_id: str, templates: tuple[Template, ...], now: datetime) -> int:
        with self._db.session() as s:
            s.execute(delete(BiometricTemplate).where(BiometricTemplate.student_id == student_id))
            for template in templates:
                row_id = str(uuid.uuid4())
                vector = np.asarray(template.vector, dtype="<f4").tobytes()
                nonce, ct = self._cipher.encrypt(
                    vector,
                    _aad(row_id, student_id, template.model_id, template.template_version),
                )
                s.add(
                    BiometricTemplate(
                        id=row_id,
                        student_id=student_id,
                        model_id=template.model_id,
                        template_version=template.template_version,
                        nonce=nonce,
                        ciphertext=ct,
                        created_at=now,
                    )
                )
        return len(templates)

    def load(self, student_id: str) -> list[Template]:
        with self._db.session() as s:
            rows = s.scalars(
                select(BiometricTemplate).where(BiometricTemplate.student_id == student_id)
            ).all()
            return [self._decrypt(row) for row in rows]

    def _decrypt(self, row: BiometricTemplate) -> Template:
        raw = self._cipher.decrypt(
            row.nonce,
            row.ciphertext,
            _aad(row.id, row.student_id, row.model_id, row.template_version),
        )
        return Template(
            row.model_id, row.template_version, np.frombuffer(raw, dtype="<f4").astype(np.float32)
        )

    def load_compatible(
        self, student_ids: list[str], model_id: str, version: int
    ) -> dict[str, list[Template]]:
        """This model's templates by student, in one query. Students without any are left out."""
        by_student: dict[str, list[Template]] = {}
        with self._db.session() as s:
            rows = s.scalars(
                select(BiometricTemplate).where(
                    BiometricTemplate.student_id.in_(student_ids),
                    BiometricTemplate.model_id == model_id,
                    BiometricTemplate.template_version == version,
                )
            ).all()
            for row in rows:
                by_student.setdefault(row.student_id, []).append(self._decrypt(row))
        return by_student

    def compatible_count(self, student_id: str, model_id: str, version: int) -> int:
        with self._db.session() as s:
            return int(
                s.scalar(
                    select(func.count())
                    .select_from(BiometricTemplate)
                    .where(
                        BiometricTemplate.student_id == student_id,
                        BiometricTemplate.model_id == model_id,
                        BiometricTemplate.template_version == version,
                    )
                )
                or 0
            )

    def enrolled_student_ids(self, model_id: str, version: int) -> set[str]:
        with self._db.session() as s:
            return set(
                s.scalars(
                    select(BiometricTemplate.student_id)
                    .distinct()
                    .where(
                        BiometricTemplate.model_id == model_id,
                        BiometricTemplate.template_version == version,
                    )
                ).all()
            )

    def delete(self, student_id: str) -> int:
        with self._db.session() as s:
            result = s.execute(
                delete(BiometricTemplate).where(BiometricTemplate.student_id == student_id)
            )
            return int(getattr(result, "rowcount", 0) or 0)

    def delete_all(self) -> int:
        with self._db.session() as s:
            result = s.execute(delete(BiometricTemplate))
            return int(getattr(result, "rowcount", 0) or 0)

    def count(self) -> int:
        with self._db.session() as s:
            return int(s.scalar(select(func.count()).select_from(BiometricTemplate)) or 0)
