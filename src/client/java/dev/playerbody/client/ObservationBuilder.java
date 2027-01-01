package dev.playerbody.client;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import dev.playerbody.core.ControlState;
import dev.playerbody.core.InputSnapshot;
import dev.playerbody.core.Keys;
import dev.playerbody.core.PlayerBody;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.multiplayer.MultiPlayerGameMode;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EquipmentSlot;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.monster.Enemy;
import net.minecraft.world.entity.monster.Creeper;
import net.minecraft.world.inventory.AbstractContainerMenu;
import net.minecraft.world.inventory.Slot;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.EntityHitResult;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;

import java.util.Comparator;
import java.util.List;

/**
 * Builds a player-centric observation on the client thread. No server-side
 * state, inventories, ore maps or other hidden information is consulted.
 * Nearby blocks and entities are line-of-sight filtered with the client's own
 * raycast, so a wall is opaque here just as it is to the player.
 */
public final class ObservationBuilder {
    private final Minecraft client;
    private final BodyConfig config;

    public ObservationBuilder(Minecraft client, BodyConfig config) {
        this.client = client;
        this.config = config;
    }

    public JsonObject build(ControlState control) {
        JsonObject root = new JsonObject();
        root.addProperty("protocol", PlayerBody.PROTOCOL);
        root.addProperty("ok", true);
        root.addProperty("now_ms", System.nanoTime() / 1_000_000L);

        Screen screen = client.gui == null ? null : client.gui.screen();
        root.addProperty("screen_open", screen != null);
        if (screen == null) {
            root.add("screen_type", JsonNull.INSTANCE);
            root.add("screen", JsonNull.INSTANCE);
        } else {
            root.addProperty("screen_type", screen.getClass().getSimpleName());
            JsonObject screenJson = containerScreen(screen);
            root.add("screen", screenJson == null ? JsonNull.INSTANCE : screenJson);
        }

        LocalPlayer player = client.player;
        ClientLevel level = client.level;
        boolean connected = player != null && level != null;
        root.addProperty("connected", connected);
        root.add("input", inputSnapshot(control.snapshot(System.nanoTime())));
        if (!connected) {
            return root;
        }

        root.add("player", player(player));
        root.add("senses", senses(level, player));
        return root;
    }

    private static JsonObject containerScreen(Screen screen) {
        if (!(screen instanceof AbstractContainerScreen<?> container)) {
            return null;
        }
        AbstractContainerMenu menu = container.getMenu();
        JsonObject json = new JsonObject();
        json.addProperty("container_id", menu.containerId);
        json.addProperty("menu_type", menu.getClass().getSimpleName());
        json.add("carried", itemStack(menu.getCarried()));
        JsonArray slots = new JsonArray();
        for (Slot slot : menu.slots) {
            JsonObject entry = new JsonObject();
            entry.addProperty("index", slot.index);
            entry.add("item", itemStack(slot.getItem()));
            slots.add(entry);
        }
        json.add("slots", slots);
        return json;
    }

    private static JsonObject inputSnapshot(InputSnapshot snapshot) {
        JsonObject input = new JsonObject();
        input.addProperty("active", snapshot.active());
        input.addProperty("seq", snapshot.seq());
        input.addProperty("lease_ms", snapshot.leaseMs());
        input.addProperty("remaining_ms", snapshot.remainingMs());
        input.add("keys", keys(snapshot.keys()));
        return input;
    }

    private static JsonObject keys(Keys keys) {
        JsonObject obj = new JsonObject();
        obj.addProperty("forward", keys.forward());
        obj.addProperty("back", keys.backward());
        obj.addProperty("left", keys.left());
        obj.addProperty("right", keys.right());
        obj.addProperty("jump", keys.jump());
        obj.addProperty("sneak", keys.sneak());
        obj.addProperty("sprint", keys.sprint());
        obj.addProperty("attack", keys.attack());
        obj.addProperty("use", keys.use());
        return obj;
    }

    private JsonObject player(LocalPlayer player) {
        JsonObject obj = new JsonObject();
        obj.addProperty("name", player.getGameProfile().name());
        obj.add("position", vec(player.position()));
        // getKnownSpeed() is the displacement of the last completed tick. Convert
        // it to blocks/second so controllers can reason in human-scale units.
        // (getDeltaMovement() is no longer the player's actual motion in 26.x.)
        // A teleport is not locomotion: a displacement no vanilla player could
        // make in one tick is reported as zero rather than as 300 m/s.
        Vec3 knownSpeed = player.getKnownSpeed();
        boolean teleportSized = knownSpeed.horizontalDistance() > 2.0 || Math.abs(knownSpeed.y) > 6.0;
        obj.add("velocity", vec(teleportSized ? Vec3.ZERO : knownSpeed.scale(20.0)));
        obj.addProperty("yaw", player.getYRot());
        obj.addProperty("pitch", player.getXRot());
        obj.addProperty("on_ground", player.onGround());
        obj.addProperty("sprinting", player.isSprinting());
        obj.addProperty("sneaking", player.isShiftKeyDown());
        obj.addProperty("in_water", player.isInWater());
        obj.addProperty("underwater", player.isUnderWater());
        obj.addProperty("health", player.getHealth());
        obj.addProperty("food", player.getFoodData().getFoodLevel());
        obj.addProperty("fall_distance", player.fallDistance);
        obj.addProperty("tick", player.tickCount);
        obj.addProperty("half_width", player.getBbWidth() / 2.0f);
        obj.addProperty("height", player.getBbHeight());
        obj.addProperty("eye_height", player.getEyeHeight());
        obj.addProperty("horizontal_collision", player.horizontalCollision);
        obj.addProperty("vertical_collision", player.verticalCollision);
        obj.addProperty("riding", player.isPassenger());
        obj.addProperty("spectator", player.isSpectator());
        obj.addProperty("selected_slot", player.getInventory().getSelectedSlot());
        obj.add("main_hand", itemStack(player.getMainHandItem()));
        obj.add("off_hand", itemStack(player.getItemBySlot(EquipmentSlot.OFFHAND)));
        obj.addProperty("attack_strength", player.getAttackStrengthScale(0.0F));
        obj.add("hotbar", hotbar(player));
        obj.add("using_item", usingItem(player));
        obj.add("breaking", breaking());
        return obj;
    }

    private static JsonArray hotbar(LocalPlayer player) {
        JsonArray hotbar = new JsonArray();
        for (int slot = 0; slot < 9; slot++) {
            ItemStack stack = player.getInventory().getItem(slot);
            JsonObject entry = new JsonObject();
            entry.addProperty("slot", slot);
            entry.addProperty("item", BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());
            entry.addProperty("count", stack.getCount());
            hotbar.add(entry);
        }
        return hotbar;
    }

    private static JsonObject usingItem(LocalPlayer player) {
        JsonObject using = new JsonObject();
        boolean active = player.isUsingItem();
        using.addProperty("active", active);
        if (active) {
            using.add("item", itemStack(player.getUseItem()));
            using.addProperty("remaining_ticks", player.getUseItemRemainingTicks());
            using.addProperty("ticks_used", player.getTicksUsingItem());
        }
        return using;
    }

    private JsonObject breaking() {
        JsonObject breaking = new JsonObject();
        MultiPlayerGameMode gameMode = client.gameMode;
        boolean active = gameMode != null && gameMode.isDestroying();
        breaking.addProperty("active", active);
        breaking.addProperty("progress", active ? gameMode.destroyProgress : 0.0F);
        if (active && gameMode.destroyBlockPos != null) {
            breaking.addProperty("x", gameMode.destroyBlockPos.getX());
            breaking.addProperty("y", gameMode.destroyBlockPos.getY());
            breaking.addProperty("z", gameMode.destroyBlockPos.getZ());
        }
        return breaking;
    }

    private JsonObject senses(ClientLevel level, LocalPlayer player) {
        JsonObject senses = new JsonObject();
        senses.addProperty("dimension", level.dimension().identifier().toString());
        senses.addProperty("game_time", level.getOverworldClockTime());
        senses.add("origin", blockPos(player.blockPosition()));
        senses.add("blocks", visibleBlocks(level, player));
        senses.add("entities", visibleEntities(level, player));
        senses.add("looking_at", lookingAt());
        return senses;
    }

    private JsonArray visibleBlocks(ClientLevel level, LocalPlayer player) {
        JsonArray blocks = new JsonArray();
        BlockPos origin = player.blockPosition();
        Vec3 eye = player.getEyePosition();
        int radius = config.senseRadius();
        int vertical = config.senseVertical();

        for (int dx = -radius; dx <= radius; dx++) {
            for (int dy = -vertical; dy <= vertical; dy++) {
                for (int dz = -radius; dz <= radius; dz++) {
                    BlockPos pos = new BlockPos(origin.getX() + dx, origin.getY() + dy, origin.getZ() + dz);
                    BlockState state = level.getBlockState(pos);
                    if (state.isAir()) {
                        continue;
                    }
                    Vec3 target = new Vec3(pos.getX() + 0.5, pos.getY() + 0.5, pos.getZ() + 0.5);
                    if (!withinFov(player, target)) {
                        continue;
                    }
                    BlockHitResult hit = level.clip(new ClipContext(eye, target,
                            ClipContext.Block.OUTLINE, ClipContext.Fluid.NONE, player));
                    if (hit.getType() != HitResult.Type.MISS && !hit.getBlockPos().equals(pos)) {
                        continue;
                    }

                    JsonObject block = new JsonObject();
                    block.addProperty("x", pos.getX());
                    block.addProperty("y", pos.getY());
                    block.addProperty("z", pos.getZ());
                    block.addProperty("id", BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString());
                    block.addProperty("solid", !state.getCollisionShape(level, pos).isEmpty());
                    block.addProperty("liquid", !state.getFluidState().isEmpty());
                    blocks.add(block);
                }
            }
        }
        return blocks;
    }

    private JsonArray visibleEntities(ClientLevel level, LocalPlayer player) {
        JsonArray result = new JsonArray();
        if (config.entityRadius() <= 0 || config.maxEntities() <= 0) {
            return result;
        }

        List<Entity> entities = level.getEntities(player,
                player.getBoundingBox().inflate(config.entityRadius()),
                entity -> entity != player && entity.isAlive() && !entity.isInvisibleTo(player));
        entities.sort(Comparator.comparingDouble(entity -> entity.distanceToSqr(player)));

        Vec3 eye = player.getEyePosition();
        int included = 0;
        for (Entity entity : entities) {
            if (included >= config.maxEntities()) {
                break;
            }
            if (!withinFov(player, entity.getEyePosition())) {
                continue;
            }
            BlockHitResult hit = level.clip(new ClipContext(eye, entity.getEyePosition(),
                    ClipContext.Block.COLLIDER, ClipContext.Fluid.NONE, player));
            if (hit.getType() != HitResult.Type.MISS) {
                continue;
            }

            JsonObject json = new JsonObject();
            json.addProperty("id", entity.getId());
            json.addProperty("type", BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType()).toString());
            json.addProperty("x", entity.getX());
            json.addProperty("y", entity.getY());
            json.addProperty("z", entity.getZ());
            json.addProperty("distance", Math.sqrt(entity.distanceToSqr(player)));
            json.addProperty("yaw", entity.getYRot());
            json.addProperty("pitch", entity.getXRot());
            json.addProperty("width", entity.getBbWidth());
            json.addProperty("height", entity.getBbHeight());
            json.addProperty("eye_height", entity.getEyeHeight());
            json.addProperty("hostile", entity instanceof Enemy);
            Vec3 knownSpeed = entity.getKnownSpeed();
            boolean teleportSized = knownSpeed.horizontalDistance() > 2.0 || Math.abs(knownSpeed.y) > 6.0;
            json.add("velocity", vec(teleportSized ? Vec3.ZERO : knownSpeed.scale(20.0)));
            if (entity instanceof Creeper creeper) {
                json.addProperty("swelling", creeper.getSwelling(1.0F));
                json.addProperty("ignited", creeper.isIgnited());
            }
            if (entity instanceof LivingEntity living) {
                json.addProperty("blocking", living.isBlocking());
                json.addProperty("using_item", living.isUsingItem());
            }
            result.add(json);
            included++;
        }
        return result;
    }

    /** Client-visible view cone. 360 degrees keeps the original full-sphere senses. */
    private boolean withinFov(LocalPlayer player, Vec3 target) {
        int fov = config.senseFov();
        if (fov >= 360) {
            return true;
        }
        Vec3 direction = target.subtract(player.getEyePosition());
        if (direction.lengthSqr() < 1e-8) {
            return true;
        }
        double cosine = player.getLookAngle().dot(direction) / direction.length();
        return cosine >= Math.cos(Math.toRadians(fov / 2.0)) - 1e-9;
    }

    private JsonElement lookingAt() {
        HitResult hit = client.hitResult;
        if (hit instanceof BlockHitResult blockHit) {
            JsonObject json = new JsonObject();
            json.addProperty("kind", "block");
            json.addProperty("x", blockHit.getBlockPos().getX());
            json.addProperty("y", blockHit.getBlockPos().getY());
            json.addProperty("z", blockHit.getBlockPos().getZ());
            json.addProperty("face", blockHit.getDirection().getName());
            return json;
        }
        if (hit instanceof EntityHitResult entityHit) {
            JsonObject json = new JsonObject();
            json.addProperty("kind", "entity");
            json.addProperty("id", entityHit.getEntity().getId());
            return json;
        }
        return JsonNull.INSTANCE;
    }

    private static JsonObject itemStack(ItemStack stack) {
        JsonObject json = new JsonObject();
        json.addProperty("item", BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());
        json.addProperty("count", stack.getCount());
        return json;
    }

    private static JsonObject vec(Vec3 vec) {
        JsonObject json = new JsonObject();
        json.addProperty("x", vec.x);
        json.addProperty("y", vec.y);
        json.addProperty("z", vec.z);
        return json;
    }

    private static JsonObject blockPos(BlockPos pos) {
        JsonObject json = new JsonObject();
        json.addProperty("x", pos.getX());
        json.addProperty("y", pos.getY());
        json.addProperty("z", pos.getZ());
        return json;
    }
}
