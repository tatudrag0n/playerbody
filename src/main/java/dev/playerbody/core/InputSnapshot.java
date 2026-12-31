package dev.playerbody.core;

/** A point-in-time view of the last command and its remaining lease. */
public record InputSnapshot(long seq, long leaseMs, long remainingMs, boolean active, Keys keys) {
}

