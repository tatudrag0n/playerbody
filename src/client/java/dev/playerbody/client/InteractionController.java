package dev.playerbody.client;

import dev.playerbody.core.ControlState;
import dev.playerbody.core.Keys;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;

/**
 * Bridges leased attack/use flags into vanilla's own KeyMapping interaction path.
 *
 * <p>Minecraft.handleKeybinds() is what normally turns a mouse button into
 * startAttack/startUseItem/continueAttack. We feed the same KeyMapping state and
 * click events, so cooldowns, block breaking, item use, placement and release
 * semantics remain vanilla. While a screen is open, or no lease is active, the
 * agent-owned mapping state is released so the human can use the mouse again.</p>
 */
public final class InteractionController {
    private boolean lastAttack;
    private boolean lastUse;
    private boolean agentOwned;

    public void tick(Minecraft client, ControlState state, boolean screenOpen) {
        if (screenOpen || client.player == null) {
            release(client);
            return;
        }
        Keys keys = state.keysForTick(System.nanoTime());
        if (keys == null) {
            release(client);
            return;
        }

        KeyMapping attackKey = client.options.keyAttack;
        KeyMapping useKey = client.options.keyUse;
        boolean attack = keys.attack();
        boolean use = keys.use();

        // A KeyMapping click is a rising-edge event consumed by vanilla. A held
        // button is its isDown state; no packets or game-mode calls are forged here.
        if (attack && !lastAttack) {
            attackKey.clickCount = 1;
        }
        if (use && !lastUse) {
            useKey.clickCount = 1;
        }
        attackKey.setDown(attack);
        useKey.setDown(use);

        lastAttack = attack;
        lastUse = use;
        agentOwned = true;
    }

    /** Release agent-owned mouse state, including on lease expiry, screen open, or world leave. */
    public void release(Minecraft client) {
        if (agentOwned) {
            KeyMapping attackKey = client.options.keyAttack;
            KeyMapping useKey = client.options.keyUse;
            attackKey.setDown(false);
            useKey.setDown(false);
            attackKey.clickCount = 0;
            useKey.clickCount = 0;
            agentOwned = false;
        }
        lastAttack = false;
        lastUse = false;
    }
}
