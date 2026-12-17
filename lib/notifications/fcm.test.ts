import { describe, expect, it } from "vitest";
import { isExpoPushToken, isValidPushToken, toFcmPayload } from "./fcm";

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

describe("toFcmPayload", () => {
  it("обычный пуш показывает система", () => {
    const p = toFcmPayload({ token: "t", title: "A", body: "B" });
    expect(p.message.notification).toEqual({ title: "A", body: "B" });
    expect(p.message.apns.payload.aps).toEqual({ sound: "default" });
  });

  it("пуш с кнопками: Android только данные, iOS с категорией", () => {
    const p = toFcmPayload({
      token: "t",
      title: "A",
      body: "B",
      data: { url: "/app", mealPoint: "lunch" },
      categoryId: "food-reminder",
    });
    expect(p.message.notification).toBeUndefined();
    expect(p.message.data).toMatchObject({
      categoryId: "food-reminder",
      title: "A",
      body: "B",
      mealPoint: "lunch",
    });
    expect(p.message.android).toEqual({ priority: "HIGH" });
    expect(p.message.apns.payload.aps).toMatchObject({
      category: "food-reminder",
      alert: { title: "A", body: "B" },
    });
  });
});
