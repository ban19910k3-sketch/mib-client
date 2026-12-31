#version 120

uniform sampler2D DiffuseSampler;
uniform sampler2D PrevSampler;

uniform float Saturation;
uniform float Strength;

varying vec2 texCoord;

void main() {
    vec3 c = texture2D(DiffuseSampler, texCoord).rgb;
    float l = dot(c, vec3(0.3, 0.59, 0.11));
    c = clamp(mix(vec3(l), c, Saturation), 0.0, 1.0);
    gl_FragColor = vec4(mix(c, texture2D(PrevSampler, texCoord).rgb, Strength), 1.0);
}
