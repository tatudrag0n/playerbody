package dev.playerbody.core;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;

import java.util.Set;

/** Strict, dependency-light parser for POST /v0/input bodies. */
public final class InputCommandParser {
    private static final Set<String> ROOT_FIELDS = Set.of(
            "seq", "lease_ms", "keys", "look", "select_slot", "close_screen");
    private static final Set<String> KEY_FIELDS = Set.of(
            "forward", "back", "left", "right", "jump", "sneak", "sprint", "attack", "use");

    private InputCommandParser() {
    }

    public static InputCommand parse(String json) throws ProtocolException {
        JsonElement rootElement;
        try {
            rootElement = JsonParser.parseString(json);
        } catch (JsonParseException | IllegalStateException e) {
            throw new ProtocolException("invalid_json", "Request body is not valid JSON");
        }
        if (!rootElement.isJsonObject()) {
            throw new ProtocolException("invalid_request", "Request body must be a JSON object");
        }
        JsonObject root = rootElement.getAsJsonObject();
        rejectUnknown(root, ROOT_FIELDS, "request");

        long seq = requireLong(root, "seq", "seq");
        if (seq < 0) {
            throw new ProtocolException("invalid_seq", "seq must be zero or greater");
        }

        long leaseMs = ControlState.DEFAULT_LEASE_MS;
        if (root.has("lease_ms")) {
            leaseMs = requireLong(root, "lease_ms", "lease_ms");
            if (leaseMs < ControlState.MIN_LEASE_MS || leaseMs > ControlState.MAX_LEASE_MS) {
                throw new ProtocolException("invalid_lease", "lease_ms must be between 50 and 1000");
            }
        }

        Keys keys = parseKeys(root.get("keys"));
        Look look = parseLook(root.get("look"));

        Integer selectedSlot = null;
        if (root.has("select_slot")) {
            long slot = requireLong(root, "select_slot", "select_slot");
            if (slot < 0 || slot > 8) {
                throw new ProtocolException("invalid_slot", "select_slot must be an integer between 0 and 8");
            }
            selectedSlot = (int) slot;
        }

        boolean closeScreen = false;
        if (root.has("close_screen")) {
            JsonElement element = root.get("close_screen");
            if (!element.isJsonPrimitive() || !element.getAsJsonPrimitive().isBoolean()) {
                throw new ProtocolException("invalid_field", "close_screen must be a boolean");
            }
            closeScreen = element.getAsBoolean();
        }

        return new InputCommand(seq, leaseMs, keys, look, selectedSlot, closeScreen);
    }

    private static Keys parseKeys(JsonElement element) throws ProtocolException {
        if (element == null) {
            return Keys.NONE;
        }
        if (!element.isJsonObject()) {
            throw new ProtocolException("invalid_keys", "keys must be a JSON object");
        }
        JsonObject obj = element.getAsJsonObject();
        rejectUnknown(obj, KEY_FIELDS, "keys");
        return new Keys(
                optionalBool(obj, "forward"),
                optionalBool(obj, "back"),
                optionalBool(obj, "left"),
                optionalBool(obj, "right"),
                optionalBool(obj, "jump"),
                optionalBool(obj, "sneak"),
                optionalBool(obj, "sprint"),
                optionalBool(obj, "attack"),
                optionalBool(obj, "use"));
    }

    private static Look parseLook(JsonElement element) throws ProtocolException {
        if (element == null || element.isJsonNull()) {
            return null;
        }
        if (!element.isJsonObject()) {
            throw new ProtocolException("invalid_look", "look must be a JSON object");
        }
        JsonObject obj = element.getAsJsonObject();
        rejectUnknown(obj, Set.of("yaw", "pitch"), "look");
        double yaw = requireFinite(obj, "yaw", "look.yaw");
        double pitch = requireFinite(obj, "pitch", "look.pitch");
        return new Look(wrapDegrees(yaw), clamp(pitch, -90.0, 90.0));
    }

    private static boolean optionalBool(JsonObject obj, String field) throws ProtocolException {
        JsonElement element = obj.get(field);
        if (element == null) {
            return false;
        }
        if (!element.isJsonPrimitive() || !element.getAsJsonPrimitive().isBoolean()) {
            throw new ProtocolException("invalid_keys", "keys." + field + " must be a boolean");
        }
        return element.getAsBoolean();
    }

    private static long requireLong(JsonObject obj, String field, String path) throws ProtocolException {
        JsonElement element = obj.get(field);
        if (element == null) {
            throw new ProtocolException("missing_field", path + " is required");
        }
        if (!element.isJsonPrimitive()) {
            throw new ProtocolException("invalid_field", path + " must be a number");
        }
        JsonPrimitive primitive = element.getAsJsonPrimitive();
        if (!primitive.isNumber()) {
            throw new ProtocolException("invalid_field", path + " must be a number");
        }
        try {
            return primitive.getAsBigDecimal().longValueExact();
        } catch (ArithmeticException | NumberFormatException e) {
            throw new ProtocolException("invalid_field", path + " must be an integer");
        }
    }

    private static double requireFinite(JsonObject obj, String field, String path) throws ProtocolException {
        JsonElement element = obj.get(field);
        if (element == null) {
            throw new ProtocolException("missing_field", path + " is required");
        }
        if (!element.isJsonPrimitive() || !element.getAsJsonPrimitive().isNumber()) {
            throw new ProtocolException("invalid_field", path + " must be a number");
        }
        double value = element.getAsDouble();
        if (!Double.isFinite(value)) {
            throw new ProtocolException("invalid_field", path + " must be finite");
        }
        return value;
    }

    private static void rejectUnknown(JsonObject obj, Set<String> allowed, String where) throws ProtocolException {
        for (String field : obj.keySet()) {
            if (!allowed.contains(field)) {
                throw new ProtocolException("unknown_field", "Unknown field in " + where + ": " + field);
            }
        }
    }

    static double wrapDegrees(double degrees) {
        double wrapped = ((degrees + 180.0) % 360.0 + 360.0) % 360.0 - 180.0;
        return wrapped == -180.0 && degrees > 0 ? 180.0 : wrapped;
    }

    private static double clamp(double value, double min, double max) {
        return Math.max(min, Math.min(max, value));
    }
}
