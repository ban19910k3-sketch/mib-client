#version 120

uniform sampler2D DiffuseSampler;

uniform float Saturation;

varying vec2 texCoord;

void main() {
    vec3 c = texture2D(DiffuseSampler, texCoord).rgb;
    float l = dot(c, vec3(0.3, 0.59, 0.11));
    gl_FragColor = vec4(mix(vec3(l), c, Saturation), 1.0);
}
