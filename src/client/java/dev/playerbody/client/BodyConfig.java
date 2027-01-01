package dev.playerbody.client;

import java.io.IOException;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.Properties;

/** User-editable settings loaded from config/playerbody.properties. */
public record BodyConfig(boolean enabled, int port, int senseRadius, int senseVertical, int senseFov,
                         int entityRadius, int maxEntities, String token) {
    private static final String DEFAULTS = String.join("\n",
            "# PlayerBody BodyLink v0. Restart Minecraft after editing.",
            "# The server always binds to 127.0.0.1; it is never exposed to the network.",
            "enabled=true",
            "port=8734",
            "# Nearby-block scan box, in blocks.",
            "sense_radius=5",
            "sense_vertical=4",
            "# Horizontal+vertical view cone in degrees. 360 disables FOV filtering.",
            "sense_fov=360",
            "# Nearby entities and a cap on how many are reported.",
            "entity_radius=16",
            "max_entities=24",
            "");

    public static BodyConfig load(Path configDir) throws IOException {
        Files.createDirectories(configDir);
        Path propertiesPath = configDir.resolve("playerbody.properties");
        if (!Files.exists(propertiesPath)) {
            Files.writeString(propertiesPath, DEFAULTS, StandardCharsets.UTF_8);
        }

        Properties properties = new Properties();
        try (Reader reader = Files.newBufferedReader(propertiesPath, StandardCharsets.UTF_8)) {
            properties.load(reader);
        }

        boolean enabled = readBoolean(properties, "enabled", true);
        int port = readInt(properties, "port", 8734, 1024, 65535);
        int senseRadius = readInt(properties, "sense_radius", 5, 1, 8);
        int senseVertical = readInt(properties, "sense_vertical", 4, 1, 8);
        int senseFov = readInt(properties, "sense_fov", 360, 30, 360);
        int entityRadius = readInt(properties, "entity_radius", 16, 0, 128);
        int maxEntities = readInt(properties, "max_entities", 24, 0, 64);
        String token = loadOrCreateToken(configDir.resolve("playerbody.token"));
        return new BodyConfig(enabled, port, senseRadius, senseVertical, senseFov, entityRadius, maxEntities, token);
    }

    private static boolean readBoolean(Properties properties, String key, boolean fallback) throws IOException {
        String raw = properties.getProperty(key);
        if (raw == null) {
            return fallback;
        }
        if (raw.equalsIgnoreCase("true")) {
            return true;
        }
        if (raw.equalsIgnoreCase("false")) {
            return false;
        }
        throw new IOException("playerbody.properties: " + key + " must be true or false");
    }

    private static int readInt(Properties properties, String key, int fallback, int min, int max) throws IOException {
        String raw = properties.getProperty(key);
        if (raw == null) {
            return fallback;
        }
        try {
            int value = Integer.parseInt(raw.trim());
            if (value < min || value > max) {
                throw new IOException("playerbody.properties: " + key + " must be between " + min + " and " + max);
            }
            return value;
        } catch (NumberFormatException e) {
            throw new IOException("playerbody.properties: " + key + " must be an integer", e);
        }
    }

    private static String loadOrCreateToken(Path tokenPath) throws IOException {
        if (Files.exists(tokenPath)) {
            String existing = Files.readString(tokenPath, StandardCharsets.UTF_8).trim();
            if (!existing.isEmpty()) {
                return existing;
            }
        }
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        String token = HexFormat.of().formatHex(random);
        Files.writeString(tokenPath, token + "\n", StandardCharsets.UTF_8);
        try {
            Files.setPosixFilePermissions(tokenPath, PosixFilePermissions.fromString("rw-------"));
        } catch (UnsupportedOperationException | IOException ignored) {
            // Windows and some filesystems do not support POSIX permissions.
        }
        return token;
    }
}
