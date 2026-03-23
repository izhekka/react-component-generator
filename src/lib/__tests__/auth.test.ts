import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(),
}));

vi.mock("jose", () => ({
  jwtVerify: vi.fn(),
  SignJWT: vi.fn(),
}));

import { cookies } from "next/headers";
import { jwtVerify, SignJWT } from "jose";
import { getSession, createSession } from "../auth";

const mockCookies = vi.mocked(cookies);
const mockJwtVerify = vi.mocked(jwtVerify);
const MockSignJWT = vi.mocked(SignJWT);

describe("getSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("returns null when auth-token cookie is absent", async () => {
    mockCookies.mockResolvedValue({
      get: vi.fn().mockReturnValue(undefined),
    } as any);

    const result = await getSession();

    expect(result).toBeNull();
    expect(mockJwtVerify).not.toHaveBeenCalled();
  });

  test("returns null when auth-token cookie has no value", async () => {
    mockCookies.mockResolvedValue({
      get: vi.fn().mockReturnValue({ value: undefined }),
    } as any);

    const result = await getSession();

    expect(result).toBeNull();
    expect(mockJwtVerify).not.toHaveBeenCalled();
  });

  test("returns session payload when token is valid", async () => {
    const expectedPayload = {
      userId: "user-123",
      email: "test@example.com",
      expiresAt: new Date("2030-01-01"),
    };

    mockCookies.mockResolvedValue({
      get: vi.fn().mockReturnValue({ value: "valid-token" }),
    } as any);

    mockJwtVerify.mockResolvedValue({ payload: expectedPayload } as any);

    const result = await getSession();

    expect(result).toEqual(expectedPayload);
    expect(mockJwtVerify).toHaveBeenCalledWith("valid-token", expect.anything());
  });

  test("returns null when token verification fails", async () => {
    mockCookies.mockResolvedValue({
      get: vi.fn().mockReturnValue({ value: "invalid-token" }),
    } as any);

    mockJwtVerify.mockRejectedValue(new Error("invalid signature"));

    const result = await getSession();

    expect(result).toBeNull();
  });

  test("returns null when token is expired", async () => {
    mockCookies.mockResolvedValue({
      get: vi.fn().mockReturnValue({ value: "expired-token" }),
    } as any);

    mockJwtVerify.mockRejectedValue(new Error("JWT expired"));

    const result = await getSession();

    expect(result).toBeNull();
  });
});

describe("createSession", () => {
  const mockSign = vi.fn();
  const mockSignJWTInstance = {
    setProtectedHeader: vi.fn().mockReturnThis(),
    setExpirationTime: vi.fn().mockReturnThis(),
    setIssuedAt: vi.fn().mockReturnThis(),
    sign: mockSign,
  };
  const mockSet = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockSign.mockResolvedValue("mock-jwt-token");
    MockSignJWT.mockImplementation(() => mockSignJWTInstance as any);
    mockCookies.mockResolvedValue({ set: mockSet } as any);
  });

  test("signs JWT with correct payload", async () => {
    await createSession("user-123", "test@example.com");

    expect(MockSignJWT).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-123",
        email: "test@example.com",
        expiresAt: expect.any(Date),
      })
    );
  });

  test("configures JWT with HS256 algorithm and 7d expiry", async () => {
    await createSession("user-123", "test@example.com");

    expect(mockSignJWTInstance.setProtectedHeader).toHaveBeenCalledWith({ alg: "HS256" });
    expect(mockSignJWTInstance.setExpirationTime).toHaveBeenCalledWith("7d");
    expect(mockSignJWTInstance.setIssuedAt).toHaveBeenCalled();
  });

  test("sets auth-token cookie with the signed token", async () => {
    await createSession("user-123", "test@example.com");

    expect(mockSet).toHaveBeenCalledWith(
      "auth-token",
      "mock-jwt-token",
      expect.objectContaining({
        httpOnly: true,
        sameSite: "lax",
        path: "/",
      })
    );
  });

  test("sets cookie expiry to approximately 7 days from now", async () => {
    const before = Date.now();
    await createSession("user-123", "test@example.com");

    const cookieOptions = mockSet.mock.calls[0][2];
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    expect(cookieOptions.expires.getTime()).toBeGreaterThanOrEqual(before + sevenDaysMs - 1000);
    expect(cookieOptions.expires.getTime()).toBeLessThanOrEqual(Date.now() + sevenDaysMs + 1000);
  });

  test("sets secure cookie in production", async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";

    await createSession("user-123", "test@example.com");

    expect(mockSet).toHaveBeenCalledWith(
      "auth-token",
      "mock-jwt-token",
      expect.objectContaining({ secure: true })
    );

    process.env.NODE_ENV = originalNodeEnv;
  });

  test("does not set secure cookie in test environment", async () => {
    await createSession("user-123", "test@example.com");

    expect(mockSet).toHaveBeenCalledWith(
      "auth-token",
      "mock-jwt-token",
      expect.objectContaining({ secure: false })
    );
  });
});
