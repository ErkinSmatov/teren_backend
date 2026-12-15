import { describe, expect, it } from "vitest";
import { isExpoPushToken, isValidPushToken } from "./fcm";

const fcmToken = `dK3x:APA91b${"A".repeat(140)}`;

describe("push token format", () => {
  it("распознаёт токен Expo", () => {
    expect(isExpoPushToken("ExponentPushToken[abc123]")).toBe(true);
    expect(isValidPushToken("ExponentPushToken[abc123]")).toBe(true);
  });

  it("принимает токен FCM, но не считает его токеном Expo", () => {
    expect(isExpoPushToken(fcmToken)).toBe(false);
    expect(isValidPushToken(fcmToken)).toBe(true);
  });

  it("отклоняет мусор", () => {
    expect(isValidPushToken("")).toBe(false);
    expect(isValidPushToken("short-token")).toBe(false);
    expect(isValidPushToken(`${fcmToken} <script>`)).toBe(false);
  });
});
