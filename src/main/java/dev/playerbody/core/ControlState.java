package dev.playerbody.core;

import java.util.function.LongSupplier;

/**
 * Thread-safe control state shared by the HTTP server and the client tick loop.
 *
 * <p>The body is leased, not owned: every command carries a short expiry and the
 * vanilla keyboard takes over again as soon as that lease lapses. This keeps a
 * dead or stalled agent from leaving keys held down forever.</p>
 */
public final class ControlState {
    public static final long MIN_LEASE_MS = 50;
    public static final long MAX_LEASE_MS = 1000;
    public static final long DEFAULT_LEASE_MS = 250;

    private final LongSupplier clock;
    private boolean inWorld;
    private boolean active;
    private long seq;
    private long leaseMs;
    private long expiresAtNanos;
    private Keys keys = Keys.NONE;
    private PendingLook pendingLook;
    private Integer pendingSlot;
    private boolean pendingCloseScreen;
    private boolean pendingRespawn;

    public ControlState() {
        this(System::nanoTime);
    }

    /** Visible for tests. */
    public ControlState(LongSupplier clock) {
        this.clock = clock;
    }

    public synchronized boolean inWorld() {
        return inWorld;
    }

    public synchronized void enterWorld() {
        inWorld = true;
    }

    public synchronized void leaveWorld() {
        inWorld = false;
        active = false;
        seq = 0;
        leaseMs = 0;
        expiresAtNanos = 0;
        keys = Keys.NONE;
        pendingLook = null;
        pendingSlot = null;
        pendingCloseScreen = false;
        pendingRespawn = false;
    }

    /**
     * Accept a command. Returns false when no player is currently in a world.
     */
    public synchronized boolean accept(long seq, Keys keys, Look look, long leaseMs) {
        return accept(seq, keys, look, null, false, leaseMs);
    }

    /**
     * Accept a command. Returns false when no player is currently in a world.
     *
     * @param selectedSlot optional hotbar slot 0..8; null means no change request
     * @param closeScreen request closing the current client screen exactly once
     */
    public synchronized boolean accept(long seq, Keys keys, Look look, Integer selectedSlot,
                                       boolean closeScreen, long leaseMs) {
        if (!inWorld) {
            return false;
        }
        if (leaseMs < MIN_LEASE_MS || leaseMs > MAX_LEASE_MS) {
            throw new IllegalArgumentException("lease_ms out of range");
        }
        if (selectedSlot != null && (selectedSlot < 0 || selectedSlot > 8)) {
            throw new IllegalArgumentException("select_slot out of range");
        }
        this.seq = seq;
        this.leaseMs = leaseMs;
        this.keys = keys == null ? Keys.NONE : keys;
        this.expiresAtNanos = clock.getAsLong() + leaseMs * 1_000_000L;
        this.active = true;
        this.pendingLook = look == null ? null : new PendingLook(seq, look.yaw(), look.pitch());
        if (selectedSlot != null) {
            this.pendingSlot = selectedSlot;
        }
        if (closeScreen) {
            this.pendingCloseScreen = true;
        }
        return true;
    }

    public synchronized void stop() {
        active = false;
        expiresAtNanos = 0;
        keys = Keys.NONE;
        pendingLook = null;
        pendingSlot = null;
        pendingCloseScreen = false;
        pendingRespawn = false;
    }

    public synchronized InputSnapshot snapshot(long nowNanos) {
        boolean isActive = activeAt(nowNanos);
        long remaining = isActive ? Math.max(0, (expiresAtNanos - nowNanos) / 1_000_000L) : 0;
        return new InputSnapshot(seq, leaseMs, remaining, isActive, isActive ? keys : Keys.NONE);
    }

    /**
     * The keys VirtualInput should use for this tick, or null when the vanilla
     * keyboard should handle input instead.
     */
    public synchronized Keys keysForTick(long nowNanos) {
        return activeAt(nowNanos) ? keys : null;
    }

    /** Consume a queued absolute look direction exactly once. */
    public synchronized PendingLook takePendingLook(long nowNanos) {
        if (!activeAt(nowNanos)) {
            pendingLook = null;
            return null;
        }
        PendingLook look = pendingLook;
        pendingLook = null;
        return look;
    }

    /** Consume a queued hotbar selection exactly once, or null when none is pending. */
    public synchronized Integer takePendingSlot(long nowNanos) {
        if (!activeAt(nowNanos)) {
            pendingSlot = null;
            return null;
        }
        Integer slot = pendingSlot;
        pendingSlot = null;
        return slot;
    }

    /** Consume a queued request to close the current screen exactly once. */
    public synchronized boolean takePendingCloseScreen(long nowNanos) {
        if (!activeAt(nowNanos)) {
            pendingCloseScreen = false;
            return false;
        }
        boolean close = pendingCloseScreen;
        pendingCloseScreen = false;
        return close;
    }

    /** Queue a one-shot vanilla respawn request from the death screen. */
    public synchronized void requestRespawn() {
        pendingRespawn = true;
    }

    /** Consume a queued respawn request exactly once. */
    public synchronized boolean takePendingRespawn() {
        boolean respawn = pendingRespawn;
        pendingRespawn = false;
        return respawn;
    }

    private boolean activeAt(long nowNanos) {
        if (active && inWorld && nowNanos >= expiresAtNanos) {
            active = false;
            keys = Keys.NONE;
            pendingLook = null;
            pendingSlot = null;
            pendingCloseScreen = false;
        }
        return active && inWorld;
    }
}
