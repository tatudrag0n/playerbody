package dev.playerbody;

import dev.playerbody.core.ControlState;
import dev.playerbody.core.Keys;
import dev.playerbody.core.Look;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class InteractionControlTest {
    private static final Keys USE = new Keys(false, false, false, false, false, false, false, false, true);
    private static final Keys ATTACK = new Keys(false, false, false, false, false, false, false, true, false);

    @Test
    void slotSelectionIsConsumedOnceAndPersistsUntilApplied() {
        long[] now = {0};
        ControlState state = new ControlState(() -> now[0]);
        state.enterWorld();
        state.accept(1, Keys.NONE, null, 4, false, 500);
        state.accept(2, Keys.NONE, null, null, false, 500);
        assertEquals(4, state.takePendingSlot(now[0]));
        assertNull(state.takePendingSlot(now[0]));
    }

    @Test
    void newerSlotReplacesOlderPendingSelection() {
        ControlState state = new ControlState(() -> 0);
        state.enterWorld();
        state.accept(1, Keys.NONE, null, 2, false, 500);
        state.accept(2, Keys.NONE, null, 7, false, 500);
        assertEquals(7, state.takePendingSlot(0));
    }

    @Test
    void closeScreenIsAOneShotRequest() {
        long[] now = {0};
        ControlState state = new ControlState(() -> now[0]);
        state.enterWorld();
        state.accept(1, Keys.NONE, null, null, true, 500);
        state.accept(2, Keys.NONE, null, null, false, 500);
        assertTrue(state.takePendingCloseScreen(now[0]));
        assertFalse(state.takePendingCloseScreen(now[0]));
    }

    @Test
    void respawnIsAOneShotRequestEvenWithoutAnActiveLease() {
        ControlState state = new ControlState(() -> 0);
        state.enterWorld();
        state.requestRespawn();
        assertTrue(state.takePendingRespawn());
        assertFalse(state.takePendingRespawn());
    }

    @Test
    void expiryClearsOneShotRequests() {
        long[] now = {0};
        ControlState state = new ControlState(() -> now[0]);
        state.enterWorld();
        state.accept(1, USE, new Look(10, 0), 3, true, 50);
        now[0] = 50_000_000L;
        assertNull(state.takePendingSlot(now[0]));
        assertFalse(state.takePendingCloseScreen(now[0]));
        assertNull(state.takePendingLook(now[0]));
    }

    @Test
    void stopClearsOneShotRequests() {
        ControlState state = new ControlState(() -> 0);
        state.enterWorld();
        state.accept(1, ATTACK, null, 1, true, 500);
        state.stop();
        assertNull(state.takePendingSlot(0));
        assertFalse(state.takePendingCloseScreen(0));
    }

    @Test
    void attackAndUseAreCarriedInTheSnapshot() {
        ControlState state = new ControlState(() -> 0);
        state.enterWorld();
        state.accept(1, new Keys(false, false, false, false, false, false, true, true, true), null, 500);
        Keys active = state.snapshot(0).keys();
        assertTrue(active.attack());
        assertTrue(active.use());
        assertTrue(active.sprint());
        assertFalse(Keys.NONE.attack());
        assertFalse(Keys.NONE.use());
    }

    @Test
    void rejectsSlotOutsideTheHotbar() {
        ControlState state = new ControlState(() -> 0);
        state.enterWorld();
        assertThrows(IllegalArgumentException.class, () -> state.accept(1, Keys.NONE, null, -1, false, 250));
        assertThrows(IllegalArgumentException.class, () -> state.accept(1, Keys.NONE, null, 9, false, 250));
    }

    @Test
    void closeRequestRequiresAnActiveLease() {
        ControlState state = new ControlState(() -> 0);
        assertFalse(state.takePendingCloseScreen(0));
        state.enterWorld();
        state.accept(1, Keys.NONE, null, null, true, 250);
        assertNotNull(state.takePendingCloseScreen(0));
    }
}

