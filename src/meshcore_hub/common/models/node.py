"""Node model for tracking MeshCore network nodes."""

from datetime import datetime
from typing import TYPE_CHECKING, Optional

from sqlalchemy import Boolean, DateTime, Float, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from meshcore_hub.common.models.base import Base, TimestampMixin, UUIDMixin, utc_now

if TYPE_CHECKING:
    from meshcore_hub.common.models.node_tag import NodeTag
    from meshcore_hub.common.models.user_profile_node import UserProfileNode


class Node(Base, UUIDMixin, TimestampMixin):
    """Node model representing a MeshCore network node.

    Attributes:
        id: UUID primary key
        public_key: Node's 64-character hex public key (unique)
        name: Node display name
        adv_type: Advertisement type (chat, repeater, room, none)
        flags: Capability/status flags bitmask
        first_seen: Timestamp of first advertisement
        last_seen: Timestamp of most recent activity
        lat: GPS latitude coordinate (if available)
        lon: GPS longitude coordinate (if available)
        is_observer: True if this node has observed at least one event
        iata: Area code this node last reported under as an observer
        created_at: Record creation timestamp
        updated_at: Record update timestamp
    """

    __tablename__ = "nodes"

    public_key: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        nullable=False,
        index=True,
    )

    def __init__(self, **kwargs: object) -> None:
        super().__init__(**kwargs)
        if self.public_key and isinstance(self.public_key, str):
            self.public_key = self.public_key.lower()

    name: Mapped[Optional[str]] = mapped_column(
        String(255),
        nullable=True,
    )
    adv_type: Mapped[Optional[str]] = mapped_column(
        String(20),
        nullable=True,
    )
    flags: Mapped[Optional[int]] = mapped_column(
        Integer,
        nullable=True,
    )
    first_seen: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )
    last_seen: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        default=None,
        nullable=True,
    )
    lat: Mapped[Optional[float]] = mapped_column(
        Float,
        nullable=True,
    )
    lon: Mapped[Optional[float]] = mapped_column(
        Float,
        nullable=True,
    )
    is_observer: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default="0",
        nullable=False,
    )

    iata: Mapped[Optional[str]] = mapped_column(
        String(3),
        nullable=True,
    )

    # Relationships
    tags: Mapped[list["NodeTag"]] = relationship(
        "NodeTag",
        back_populates="node",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    user_profile_associations: Mapped[list["UserProfileNode"]] = relationship(
        "UserProfileNode",
        back_populates="node",
        cascade="all, delete-orphan",
        lazy="selectin",
    )

    __table_args__ = (
        Index("ix_nodes_last_seen", "last_seen"),
        Index("ix_nodes_adv_type", "adv_type"),
        Index("ix_nodes_is_observer", "is_observer"),
    )

    def __repr__(self) -> str:
        return f"<Node(id={self.id}, public_key={self.public_key[:12]}..., name={self.name})>"
