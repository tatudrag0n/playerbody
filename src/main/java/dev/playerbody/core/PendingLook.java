package dev.playerbody.core;

/** A look request waiting for the next client tick. */
public record PendingLook(long seq, double yaw, double pitch) {
}

