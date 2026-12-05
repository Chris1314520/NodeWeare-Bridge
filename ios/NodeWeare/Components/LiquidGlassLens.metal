#include <metal_stdlib>
#include <SwiftUI/SwiftUI_Metal.h>
using namespace metal;

// Signed distance to a capsule/rounded-box centered at origin.
static float sdCapsuleBox(float2 p, float2 halfSize, float radius) {
    float2 q = abs(p) - halfSize + float2(radius);
    return min(max(q.x, q.y), 0.0f) + length(max(q, 0.0f)) - radius;
}

/// iOS 17-18 fallback optical Liquid Glass lens refraction with Snell edge bending,
/// RGB chromatic dispersion, and Fresnel specular highlight.
[[stitchable]] half4 liquidGlassLens(
    float2 position,
    SwiftUI::Layer layer,
    float2 center,
    float2 halfSize,
    float cornerRadius,
    float activeStrength,
    float isDark
) {
    float2 rel = position - center;
    float d = sdCapsuleBox(rel, halfSize, cornerRadius);

    // Outside lens: return original pixel unchanged
    if (d >= 0.0f || activeStrength <= 0.001f) {
        return layer.sample(position);
    }

    // Normalized depth inside edge [0 at rim -> 1 toward interior]
    float edgeBand = max(min(halfSize.x, halfSize.y) * 0.58f, 1.0f);
    float depth = clamp(-d / edgeBand, 0.0f, 1.0f);

    // Approximate outward normal via finite differences of SDF
    float eps = 1.0f;
    float nx = sdCapsuleBox(rel + float2(eps, 0.0f), halfSize, cornerRadius)
             - sdCapsuleBox(rel - float2(eps, 0.0f), halfSize, cornerRadius);
    float ny = sdCapsuleBox(rel + float2(0.0f, eps), halfSize, cornerRadius)
             - sdCapsuleBox(rel - float2(0.0f, eps), halfSize, cornerRadius);
    float2 normal = normalize(float2(nx, ny) + float2(1e-5f));

    // Curved meniscus refraction strongest near rim + subtle convex zoom at center
    float rimCurve = pow(1.0f - depth, 2.2f);
    float refractMag = rimCurve * 13.0f * activeStrength;
    float zoomMag = (1.0f - rimCurve) * 0.06f * activeStrength;

    float2 baseOffset = -normal * refractMag - rel * zoomMag;

    // Chromatic RGB dispersion split near curved glass meniscus
    float dispersion = rimCurve * 2.4f * activeStrength;
    half4 sampleR = layer.sample(position + baseOffset - normal * dispersion);
    half4 sampleG = layer.sample(position + baseOffset);
    half4 sampleB = layer.sample(position + baseOffset + normal * dispersion);

    half4 refracted = half4(sampleR.r, sampleG.g, sampleB.b, sampleG.a);

    // Fresnel specular rim highlight (stronger along top curvature)
    float topBias = clamp(-normal.y * 0.5f + 0.5f, 0.0f, 1.0f);
    float fresnel = pow(1.0f - depth, 4.0f) * (0.45f + 0.55f * topBias) * activeStrength;
    half3 glassTint = isDark > 0.5f ? half3(0.90h, 0.94h, 1.00h) : half3(1.00h, 1.00h, 1.00h);
    half tintMix = isDark > 0.5f ? half(0.07f * activeStrength) : half(0.14f * activeStrength);

    half3 rgb = mix(refracted.rgb, glassTint, tintMix);
    rgb = mix(rgb, glassTint, half(clamp(fresnel * 0.65f, 0.0f, 0.75f)));

    return half4(rgb, refracted.a);
}
