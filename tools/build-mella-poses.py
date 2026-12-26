"""Build the 98 Mella poses from an inspected PoseWear reference catalogue.

python tools/build-mella-poses.py --catalog /path/reference-catalog.json
The rig is read only. Targets are in the existing web coordinates (+Y up,
+Z front, +X the character's left). Rotations are degrees, intrinsic XYZ,
around world-aligned bind axes, composed after the inherited deformation.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
IDENTITY = np.eye(3)


def unit(value):
    vector = np.asarray(value, dtype=float)
    return vector / np.linalg.norm(vector)


def axis_rotation(axis, degrees):
    x, y, z = unit(axis)
    angle = math.radians(degrees)
    c, s, t = math.cos(angle), math.sin(angle), 1 - math.cos(angle)
    return np.array([[t*x*x+c, t*x*y-s*z, t*x*z+s*y],
                     [t*x*y+s*z, t*y*y+c, t*y*z-s*x],
                     [t*x*z-s*y, t*y*z+s*x, t*z*z+c]])


def euler_rotation(angles):
    return (axis_rotation([1, 0, 0], angles[0]) @
            axis_rotation([0, 1, 0], angles[1]) @
            axis_rotation([0, 0, 1], angles[2]))


def euler_angles(matrix):
    y = math.asin(float(np.clip(matrix[0, 2], -1, 1)))
    if abs(matrix[0, 2]) < .9999999:
        x = math.atan2(-matrix[1, 2], matrix[2, 2])
        z = math.atan2(-matrix[0, 1], matrix[0, 0])
    else:
        x, z = math.atan2(matrix[2, 1], matrix[1, 1]), 0
    return [round(math.degrees(angle), 6) for angle in [x, y, z]]


def between(source, destination):
    source, destination = unit(source), unit(destination)
    cross = np.cross(source, destination)
    dot = float(np.clip(source @ destination, -1, 1))
    if np.linalg.norm(cross) < 1e-9:
        if dot > 0:
            return IDENTITY.copy()
        alternate = [1, 0, 0] if abs(source[0]) < .9 else [0, 1, 0]
        return axis_rotation(np.cross(source, alternate), 180)
    return axis_rotation(cross, math.degrees(math.acos(dot)))


def frame(direction, normal):
    direction = unit(direction)
    normal = unit(np.asarray(normal) - direction * (direction @ normal))
    return np.column_stack((direction, normal, np.cross(direction, normal)))


def quaternion_matrix(value):
    x, y, z, w = unit(value)
    return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                     [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                     [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])


def hinge_solve(bind_upper, bind_lower, axis, target_upper, target_lower):
    """Keep the bend joint on its native hinge; aim its parent at the targets."""
    desired = float(unit(target_upper) @ unit(target_lower))
    upper, lower, axis = unit(bind_upper), unit(bind_lower), unit(axis)
    a = float(upper @ lower - (upper @ axis)*(lower @ axis))
    b = float(upper @ np.cross(axis, lower))
    c = float((upper @ axis)*(lower @ axis))
    radius = math.hypot(a, b)
    phase = math.atan2(b, a)
    angle = math.acos(float(np.clip((desired-c)/radius, -1, 1)))
    candidates = [((phase+offset+math.pi)%(2*math.pi))-math.pi for offset in (angle, -angle)]
    positive = [value for value in candidates if value >= -.001]
    bend_angle = min(positive, key=abs) if positive else min(candidates, key=abs)
    bend = axis_rotation(axis, math.degrees(bend_angle))
    bind_plane = np.cross(bind_upper, bend @ bind_lower)
    target_plane = np.cross(target_upper, target_lower)
    if np.linalg.norm(bind_plane) < 1e-7 or np.linalg.norm(target_plane) < 1e-7:
        parent = between(bind_upper, target_upper)
    else:
        parent = frame(target_upper, target_plane) @ frame(bind_upper, bind_plane).T
    return parent, bend


def rounded(value):
    return [round(float(number), 6) for number in value]


def twist_angle(matrix, axis):
    angle = math.acos(float(np.clip((np.trace(matrix)-1)/2, -1, 1)))
    if angle < 1e-8:
        return 0
    if abs(math.sin(angle)) < 1e-6:
        values, vectors = np.linalg.eig(matrix)
        direction = np.real(vectors[:, np.argmin(abs(values-1))])
    else:
        direction = np.array([matrix[2, 1]-matrix[1, 2], matrix[0, 2]-matrix[2, 0], matrix[1, 0]-matrix[0, 1]]) / (2*math.sin(angle))
    projected = float(unit(direction) @ unit(axis))*math.sin(angle/2)
    return math.degrees(2*math.atan2(projected, math.cos(angle/2)))


# Each row was calibrated against its downloaded front reference, including
# the supporting side, raised knee, elbow spread, wrist direction and head tilt.
# Arms are ordered character right, character left.
FULL = {
    1: dict(lower='one-up-l', arms=('support', 'knee'), torso=(-12, -5, 3), head=(3, 5, -5)),
    2: dict(lower='sweep-l', arms=('support', 'thigh'), torso=(-7, 7, 9), head=(0, 4, 12)),
    3: dict(lower='sit-straight', arms=('support', 'support'), torso=(-9, 0, 0), head=(-5, 0, 0)),
    4: dict(lower='knees-up-left', arms=('support-wide', 'support-wide'), torso=(-5, 4, 0), head=(0, -14, -5)),
    5: dict(lower='one-up-l', arms=('cross-knee', 'hair'), torso=(-2, 8, -7), head=(4, -12, -9)),
    6: dict(lower='sweep-l', arms=('support', 'hip'), torso=(-10, -8, 4), head=(3, -5, -5)),
    7: dict(lower='sit-straight', arms=('elbow-rest', 'elbow-rest'), torso=(-28, 0, 0), head=(12, 0, 0)),
    8: dict(lower='knees-up', arms=('nape', 'nape'), torso=(-5, 0, 0), head=(8, 0, 0)),
    9: dict(lower='sit-close', arms=('support-wide', 'hip'), torso=(-9, 8, 12), head=(0, -3, 12)),
    10: dict(lower='side-r', arms=('ankle', 'support-near'), torso=(25, 8, 14), head=(5, -8, 9)),
    11: dict(lower='sit-close', arms=('nape-wide', 'nape-wide'), torso=(-19, 0, 0), head=(-8, 0, 0)),
    12: dict(lower='one-up-r', arms=('chin', 'support'), torso=(3, -8, 4), head=(2, -10, 6)),
    13: dict(lower='lifted-both', arms=('support-wide', 'support-wide'), torso=(-27, -5, 0), head=(10, 4, 10)),
    14: dict(lower='one-up-l-close', arms=('support', 'ankle'), torso=(-7, 8, 3), head=(3, -3, 11)),
    15: dict(lower='contrapposto-r', arms=('hip-front', 'down-side'), torso=(0, -4, 16), hip=(0, 0, -16), head=(0, -7, -5)),
    16: dict(lower='stand-close', arms=('hair-high', 'hair-high'), torso=(-4, 0, 0), head=(5, 0, 0)),
    17: dict(lower='weight-l', arms=('down-back', 'down'), torso=(0, -32, -5), head=(0, 53, -7)),
    18: dict(lower='stand', arms=('hip', 'hip'), torso=(-3, 0, 0), head=(0, 0, 0)),
    19: dict(lower='stand-close', arms=('up', 'up'), torso=(-3, 0, 0), head=(-2, 0, 0)),
    20: dict(lower='weight-r', arms=('hip', 'nape'), torso=(-2, 7, 5), hip=(0, 0, -4), head=(0, -12, -8)),
    21: dict(lower='weight-l', arms=('neck', 'thigh-high'), torso=(7, -8, -5), head=(7, 9, 11)),
    22: dict(lower='stand-close', arms=('rear', 'rear'), torso=(-12, 0, 0), head=(-4, 0, 0)),
    24: dict(lower='kick-l', arms=('down', 'nape'), torso=(-2, -5, 4), head=(0, 3, -8)),
    25: dict(lower='wide', arms=('hip-wide', 'hip-wide'), torso=(-2, 0, 0), head=(0, 0, 0)),
    26: dict(lower='weight-r', arms=('hip', 'up'), torso=(0, 6, 12), hip=(0, 0, -5), head=(0, 0, 10)),
    27: dict(lower='stand', arms=('nape-wide', 'nape-wide'), torso=(-7, 0, 0), head=(5, 0, 0)),
    29: dict(lower='weight-l', arms=('hip', 'hair-back'), torso=(-5, -12, -4), head=(0, 13, -8)),
    30: dict(lower='tiptoe', arms=('v-up', 'v-up'), torso=(-2, 0, 0), head=(-5, 0, 0)),
    31: dict(lower='kneel', arms=('thigh', 'thigh'), torso=(3, 0, 0), head=(6, 0, 0), arm_offset=(0, .07, .36)),
    32: dict(lower='kneel-close', arms=('nape', 'nape'), torso=(-3, 0, 0), head=(8, 0, 0)),
    33: dict(lower='half-r', arms=('knee', 'cross-knee'), torso=(29, 0, 0), head=(7, 0, 0)),
    34: dict(lower='kneel', arms=('thigh', 'thigh'), torso=(-26, 0, 0), head=(-23, 0, 0)),
    35: dict(lower='kneel-close', arms=('up', 'up'), torso=(-3, 0, 0), head=(-8, 0, 0)),
    36: dict(lower='kneel-wide', arms=('hip', 'hair'), torso=(-3, 10, 6), head=(0, -12, 9)),
    37: dict(lower='half-l', arms=('thigh', 'chin'), torso=(-4, -5, -4), head=(-20, -12, 0)),
    38: dict(lower='heel-sit', arms=('support-wide', 'v-up'), torso=(-2, 5, 32), head=(0, 0, 11)),
    39: dict(lower='kneel-wide', arms=('hip-wide', 'hip-wide'), torso=(-17, 0, 0), head=(-17, 0, 0)),
    40: dict(lower='kneel', arms=('thigh-high', 'hair-high'), torso=(0, 11, -12), head=(0, -9, 13)),
    41: dict(lower='w-sit', arms=('thigh', 'thigh'), torso=(7, 0, 0), head=(3, 0, -4)),
    42: dict(lower='w-sit-wide', arms=('floor-front', 'floor-front'), torso=(22, 0, 0), head=(6, 0, 0)),
    43: dict(lower='w-sit-close', arms=('nape', 'nape'), torso=(-5, 0, 0), head=(7, 0, 0)),
    44: dict(lower='w-sit-wide', arms=('support', 'support'), torso=(-12, 0, 0), head=(-4, 0, 0)),
    45: dict(lower='side-r', arms=('thigh', 'support'), torso=(0, 8, 5), head=(0, -5, 8)),
    46: dict(lower='side-l', arms=('support', 'cheek'), torso=(-2, -5, -8), head=(0, -6, -12)),
    47: dict(lower='side-l-long', arms=('support-wide', 'v-up'), torso=(-3, 9, 17), head=(0, -5, 11)),
    48: dict(lower='w-sit', arms=('thigh', 'neck'), torso=(0, -6, 5), head=(0, 9, 10)),
    49: dict(lower='lie-straight', arms=('nape-high', 'nape-high'), torso=(-7, 0, 0), head=(3, 0, 0), root=(-90, 0, 0)),
    50: dict(lower='side-lying', arms=('hip', 'chin'), torso=(2, -7, -9), head=(0, 0, -10), root=(0, 0, -90)),
    51: dict(lower='prone-feet-up', arms=('prone-rest', 'prone-rest'), torso=(-14, 0, 0), head=(-13, 0, 0), root=(90, 0, 0)),
    52: dict(lower='supine-one-up-l', arms=('v-up', 'hip'), torso=(-4, -7, 8), head=(0, 8, 10), root=(-90, 0, 0)),
    54: dict(lower='side-lying-straight', arms=('nape', 'thigh-high'), torso=(0, 7, 7), head=(0, 0, 8), root=(0, 0, 90)),
    56: dict(lower='legs-up', arms=('out-low', 'out-low'), torso=(2, 0, 0), head=(4, 0, 0), root=(-90, 0, 0)),
    57: dict(lower='side-lying-straight', arms=('up', 'thigh'), torso=(0, -6, 5), head=(0, 3, 5), root=(0, 0, -90)),
    58: dict(lower='prone-straight', arms=('pillow', 'pillow'), torso=(-5, 0, 0), head=(10, 6, 0), root=(90, 0, 0)),
    59: dict(lower='supine-knees', arms=('v-up-bent', 'v-up-bent'), torso=(-18, 0, 0), head=(-6, 0, 0), root=(-90, 0, 0)),
    61: dict(lower='squat', arms=('knee', 'knee'), torso=(17, 0, 0), head=(-10, 0, 0)),
    62: dict(lower='squat-wide', arms=('floor-side', 'knee'), torso=(14, -12, 16), head=(-15, 25, 3)),
    63: dict(lower='squat-close', arms=('chin', 'knee'), torso=(15, 0, 0), head=(-9, 0, 0)),
    64: dict(lower='squat', arms=('hair', 'thigh'), torso=(10, 7, -6), head=(-7, 0, 9)),
    65: dict(lower='squat-toe', arms=('floor-front', 'floor-front'), torso=(20, 0, 0), head=(-26, 0, 0)),
    66: dict(lower='squat-close', arms=('floor-side', 'knee'), torso=(20, -29, 16), head=(-8, 44, 0)),
    67: dict(lower='wide-soft', arms=('knee', 'knee'), torso=(96, 0, 0), head=(-43, 0, 0)),
    68: dict(lower='stand-close', arms=('shin', 'shin'), torso=(126, 0, 0), head=(-35, 0, 0)),
    69: dict(lower='weight-r', arms=('thigh', 'hip'), torso=(42, -7, 7), head=(-35, 8, 0)),
    70: dict(lower='wide-soft', arms=('thigh', 'thigh'), torso=(42, 0, 0), head=(-27, 0, 0)),
    71: dict(lower='wide-soft', arms=('hang', 'hang'), torso=(82, 0, 0), head=(15, 0, 0)),
    72: dict(lower='balance-r', arms=('balance-reach', 'balance-reach'), hip=(51, 0, -3), torso=(12, 0, 0), head=(-42, 0, 0)),
    73: dict(lower='wide', arms=('hip', 'hip'), torso=(-43, 0, 0), head=(-35, 0, 0)),
    74: dict(lower='heel-sit-wide', arms=('support', 'support'), torso=(-39, 0, 0), head=(-26, 0, 0)),
    75: dict(lower='wide-soft', arms=('v-up', 'v-up'), torso=(-30, 0, 0), head=(-27, 0, 0)),
    77: dict(lower='weight-l', arms=('out', 'out'), torso=(0, 46, -6), head=(0, -16, 0)),
    78: dict(lower='heel-sit', arms=('hip', 'support'), torso=(-3, -35, -9), head=(0, 52, 0)),
    79: dict(lower='sit-close', arms=('support', 'thigh'), torso=(-8, 29, 7), head=(0, -18, 10)),
}

UPPER = {
    1: dict(arms=('heart', 'heart'), head=(0, 0, -12)),
    2: dict(arms=('heart-overhead', 'heart-overhead'), torso=(-3, 0, 0)),
    3: dict(arms=('finger-heart', 'hip'), head=(0, 0, -11)),
    4: dict(arms=('peace-chin', 'peace-chin'), head=(3, 0, 0)),
    5: dict(arms=('gyaru', 'hip'), head=(0, 0, -8)),
    6: dict(arms=('fist-cheek', 'fist-cheek'), torso=(5, 0, 0), head=(5, 0, 0)),
    7: dict(arms=('bunny', 'bunny'), head=(8, 0, 0)),
    8: dict(arms=('cat-high', 'cat-low'), head=(0, 0, 7)),
    9: dict(arms=('claw', 'claw'), torso=(6, 0, 0), head=(0, 0, 0)),
    10: dict(arms=('shush', 'rear'), head=(0, 0, -5)),
    11: dict(arms=('cover-eye', 'hip'), head=(0, 0, 13)),
    12: dict(arms=('kiss', 'chest'), head=(-3, 0, 0)),
    13: dict(arms=('flower', 'flower'), head=(2, 0, 0)),
    14: dict(arms=('poke', 'cross-waist'), head=(0, 0, 14)),
    15: dict(arms=('mouth-paw', 'mouth-paw'), torso=(5, 0, 0), head=(7, 0, 0)),
    16: dict(arms=('prayer', 'prayer'), torso=(0, 0, -5), head=(0, 0, -16)),
    17: dict(arms=('hug-low', 'hug-high'), torso=(7, 0, 0), head=(9, 0, 0)),
    18: dict(arms=('frame-low', 'frame-high'), head=(0, 0, 9)),
    19: dict(arms=('ear', 'chest'), head=(0, 0, -17)),
    20: dict(arms=('cup', 'cup'), head=(4, 0, 0)),
    21: dict(arms=('salute', 'hip'), head=(0, 0, -4)),
    22: dict(arms=('point-camera', 'hip'), torso=(4, -4, 0), head=(-3, 4, 0)),
    23: dict(arms=('yawn', 'stretch'), torso=(-5, 0, 10), head=(-8, 0, 12)),
    24: dict(arms=('half-heart', 'chest'), head=(0, 0, 7)),
    25: dict(arms=('peek', 'peek'), torso=(3, 0, 0), head=(3, 0, 0)),
}

# Desired thigh and shin directions are anatomical directions, not joint-axis
# guesses. The builder uses native segment lengths and solves the rotations.
# Grounded seated variants place the two ankles on the same support plane.
LEG = {
    'stand': (((-.04, -1, .015), (.015, -1, -.015)), ((.04, -1, .015), (-.015, -1, -.015))),
    'stand-close': (((.025, -1, .02), (0, -1, -.02)), ((-.025, -1, .02), (0, -1, -.02))),
    'wide': (((-.23, -1, .025), (-.12, -1, -.025)), ((.23, -1, .025), (.12, -1, -.025))),
    'wide-soft': (((-.2, -.94, .28), (-.08, -1, -.2)), ((.2, -.94, .28), (.08, -1, -.2))),
    'weight-r': (((-.02, -1, .01), (0, -1, -.01)), ((.18, -.98, .12), (.12, -1, -.12))),
    'contrapposto-r': (((.02, -1, .025), (0, -1, -.025)), ((.32, -.98, .08), (.32, -1, -.08))),
    'weight-l': (((-.19, -.98, .14), (-.12, -1, -.13)), ((.02, -1, .01), (0, -1, -.01))),
    'tiptoe': (((-.035, -1, 0), (0, -1, .02)), ((.035, -1, 0), (0, -1, .02))),
    'kick-l': (((0, -1, 0), (0, -1, 0)), ((.18, -.95, -.3), (.05, .8, -.6))),
    'balance-r': (((-.27, -.10, -1), (-.27, -.10, -1)), ((.03, -1, .01), (0, -1, -.01))),
    'sit-straight': (((-.045, .03, 1), (-.02, 0, 1)), ((.045, .03, 1), (.02, 0, 1))),
    'sit-close': (((.05, .03, 1), (.025, 0, 1)), ((-.05, .03, 1), (-.025, 0, 1))),
    'one-up-l': (((-.17, .03, 1), (-.06, 0, 1)), ((.16, .45, .89), (.04, -.9, -.25))),
    'one-up-r': (((-.17, .45, .89), (-.02, -.9, -.25)), ((.2, .03, 1), (.12, 0, 1))),
    'one-up-l-close': (((-.12, .03, 1), (.04, 0, 1)), ((.12, .43, .9), (.015, -.88, -.35))),
    'knees-up': (((.07, .45, .89), (-.20, -.86, -.51)), ((-.07, .45, .89), (.20, -.86, -.51))),
    'knees-up-left': (((.34, .45, .89), (.06, -.9, -.42)), ((.23, .45, .89), (.03, -.9, -.42))),
    'sweep-l': (((.2, .03, 1), (.32, 0, 1)), ((.37, .03, 1), (.3, 0, 1))),
    'sweep-r': (((-.33, .03, 1), (-.3, 0, 1)), ((-.22, .03, 1), (-.32, 0, 1))),
    'lifted-both': (((.04, .54, .76), (.01, .42, .91)), ((-.04, .54, .76), (-.01, .42, .91))),
    'kneel': (((-.07, -1, .035), (-.12, .015, -1)), ((.07, -1, .035), (.12, .015, -1))),
    'kneel-close': (((.015, -1, .025), (-.1, .015, -1)), ((-.015, -1, .025), (.1, .015, -1))),
    'kneel-wide': (((-.2, -1, .04), (-.15, .015, -1)), ((.2, -1, .04), (.15, .015, -1))),
    'half-r': (((-.08, -.05, 1), (-.01, -1, .02)), ((.08, -1, .03), (.12, .015, -1))),
    'half-l': (((-.08, -1, .03), (-.12, .015, -1)), ((.08, -.05, 1), (.01, -1, .02))),
    'heel-sit': (((-.08, -.02, 1), (-.16, .025, -1)), ((.08, -.02, 1), (.16, .025, -1))),
    'heel-sit-wide': (((-.25, -.02, 1), (-.16, .025, -1)), ((.25, -.02, 1), (.16, .025, -1))),
    'w-sit': (((-.24, -.01, 1), (-.58, .03, -1)), ((.24, -.01, 1), (.58, .03, -1))),
    'w-sit-wide': (((-.37, -.01, 1), (-.65, .03, -1)), ((.37, -.01, 1), (.65, .03, -1))),
    'w-sit-close': (((-.08, -.01, 1), (-.59, .03, -1)), ((.08, -.01, 1), (.59, .03, -1))),
    'side-r': (((-.34, -.025, 1), (-.65, .02, -1)), ((-.68, -.025, 1), (-.65, .02, -1))),
    'side-l': (((.68, -.025, 1), (.65, .02, -1)), ((.34, -.025, 1), (.65, .02, -1))),
    'side-l-long': (((.6, -.025, 1), (.95, .02, .33)), ((.42, -.025, 1), (.95, .02, .32))),
    'squat': (((-.34, .45, 1), (.34, 0, -1)), ((.34, .45, 1), (-.34, 0, -1))),
    'squat-close': (((-.16, .45, 1), (.16, 0, -1)), ((.16, .45, 1), (-.16, 0, -1))),
    'squat-wide': (((-.43, .45, 1), (.43, 0, -1)), ((.43, .45, 1), (-.43, 0, -1))),
    'squat-toe': (((-.25, .50, 1), (.25, 0, -1)), ((.25, .50, 1), (-.25, 0, -1))),
    'lie-straight': (((-.02, -1, .015), (0, -1, -.01)), ((.02, -1, .015), (0, -1, -.01))),
    'legs-up': (((-.015, -.02, 1), (0, .015, 1)), ((.015, -.02, 1), (0, .015, 1))),
    'supine-one-up-l': (((-.08, -1, .01), (0, -1, -.01)), ((.13, .7, .72), (.02, -.69, -.72))),
    'supine-knees': (((-.07, .55, .84), (.02, -.48, -.88)), ((.07, .55, .84), (-.02, -.48, -.88))),
    'side-lying': (((-.02, -.96, .28), (0, -.87, -.49)), ((.04, -.85, .52), (0, -.65, -.76))),
    'side-lying-straight': (((-.02, -1, .015), (0, -1, -.015)), ((.02, -.99, .15), (0, -.99, -.12))),
    'prone-feet-up': (((-.035, -1, 0), (.02, .35, -.94)), ((.035, -1, 0), (-.02, .35, -.94))),
    'prone-straight': (((-.02, -1, .01), (0, -1, .01)), ((.02, -1, .01), (0, -1, .01))),
}

SEATED = {'sit-straight', 'sit-close', 'one-up-l', 'one-up-r', 'one-up-l-close',
          'knees-up', 'knees-up-left', 'sweep-l', 'sweep-r', 'w-sit', 'w-sit-wide',
          'w-sit-close', 'side-r', 'side-l', 'side-l-long', 'heel-sit', 'heel-sit-wide'}

FLEX = {
    'relaxed': ((12, 18, 10), (15, 20, 12), (18, 23, 14), (22, 28, 18), (12, 16, 12)),
    'flat': ((2, 3, 2), (3, 3, 2), (4, 4, 3), (6, 6, 4), (5, 8, 6)),
    'fist': ((64, 90, 58), (70, 94, 62), (74, 96, 64), (78, 95, 66), (28, 45, 38)),
    'peace': ((1, 2, 2), (2, 3, 2), (70, 88, 60), (76, 92, 64), (32, 40, 30)),
    'index': ((1, 1, 2), (65, 85, 60), (70, 88, 62), (74, 90, 64), (24, 35, 25)),
    'heart': ((27, 42, 30), (42, 58, 32), (53, 65, 39), (60, 72, 44), (12, 24, 18)),
    'finger-heart': ((45, 57, 25), (74, 90, 62), (77, 92, 65), (80, 94, 67), (12, 36, 25)),
    'claw': ((23, 58, 45), (25, 63, 48), (29, 66, 50), (34, 69, 52), (16, 35, 30)),
    'cat': ((55, 78, 50), (60, 82, 53), (63, 85, 55), (67, 88, 58), (20, 32, 25)),
    'frame': ((0, 2, 2), (67, 85, 58), (73, 90, 62), (77, 92, 65), (0, 4, 3)),
    'cup': ((13, 18, 10), (11, 16, 9), (15, 20, 12), (20, 25, 15), (10, 20, 15)),
}


class PoseBuilder:
    def __init__(self, rig):
        self.bones = rig['bones']
        self.ids = {bone['id']: index for index, bone in enumerate(self.bones)}
        self.centers = np.array([bone['center'] for bone in self.bones])
        self.ends = np.array([bone['end'] for bone in self.bones])
        self.parents = [bone['parent'] for bone in self.bones]
        self.hip = self.centers[self.ids['hip']]
        self.delta = {}
        self.targets = []
        self.contacts = []
        self.hand_shapes = {}

    def world(self):
        centers, transforms = [], []
        for index, parent in enumerate(self.parents):
            inherited = transforms[parent] if parent >= 0 else IDENTITY
            center = (centers[parent] + inherited @ (self.centers[index] - self.centers[parent])
                      if parent >= 0 else self.centers[index])
            centers.append(center)
            transforms.append(inherited @ self.delta.get(index, IDENTITY))
        return np.asarray(centers), np.asarray(transforms)

    def point(self, name, end=False):
        positions, transforms = self.world()
        index = self.ids[name]
        return positions[index] + (transforms[index] @ (self.ends[index] - self.centers[index]) if end else 0)

    def rotate(self, name, angles):
        self.delta[self.ids[name]] = euler_rotation(angles)

    def deform(self, name, transform):
        _, transforms = self.world()
        index = self.ids[name]
        parent = self.parents[index]
        inherited = transforms[parent] if parent >= 0 else IDENTITY
        self.delta[index] = inherited.T @ transform

    def aim(self, name, child, direction):
        _, transforms = self.world()
        index = self.ids[name]
        parent = self.parents[index]
        inherited = transforms[parent] if parent >= 0 else IDENTITY
        vector = self.centers[self.ids[child]] - self.centers[index]
        self.deform(name, between(inherited @ vector, direction) @ inherited)

    def ik(self, side, target, pole, label):
        upper, middle, tip = side + 'Shldr', side + 'ForeArm', side + 'Hand'
        start = self.point(upper)
        first = np.linalg.norm(self.centers[self.ids[middle]] - self.centers[self.ids[upper]])
        second = np.linalg.norm(self.centers[self.ids[tip]] - self.centers[self.ids[middle]])
        target = np.asarray(target, dtype=float)
        distance = float(np.linalg.norm(target - start))
        solved_distance = float(np.clip(distance, abs(first-second)+.001, first+second-.002))
        direction = unit(target - start)
        along = (first*first - second*second + solved_distance*solved_distance) / (2*solved_distance)
        height = math.sqrt(max(0, first*first - along*along))
        pole = np.asarray(pole) - start
        bend = unit(pole - direction * (pole @ direction))
        elbow = start + direction * along + bend * height
        solved_target = start + direction * solved_distance
        bind_upper = self.centers[self.ids[middle]] - self.centers[self.ids[upper]]
        bind_lower = self.centers[self.ids[tip]] - self.centers[self.ids[middle]]
        native_axis = quaternion_matrix(self.bones[self.ids[middle]]['orientation'])[:, 1] * (-1 if side == 'l' else 1)
        upper_deform, bend = hinge_solve(bind_upper, bind_lower, native_axis, elbow-start, solved_target-elbow)
        # Shoulder bend and humeral roll have separate native weight maps.
        # Move the axial rotation to ShldrTwist without moving elbow or wrist.
        _, transforms = self.world()
        inherited = transforms[self.parents[self.ids[upper]]]
        roll = axis_rotation(bind_upper, twist_angle(inherited.T @ upper_deform, bind_upper))
        self.deform(upper, upper_deform @ roll.T)
        self.delta[self.ids[side+'ShldrTwist']] = roll
        self.delta[self.ids[middle]] = bend
        actual = self.point(tip)
        self.targets.append({'bone': tip, 'label': label, 'target': rounded(target),
                             'solved': rounded(actual), 'pole': rounded(start + pole),
                             'error': round(float(np.linalg.norm(actual-target)), 8),
                             'reach': round(distance/(first+second), 6)})

    def lower(self, label):
        for side, (thigh, shin) in zip(('r', 'l'), LEG[label]):
            upper, knee, ankle = side+'Thigh', side+'Shin', side+'Foot'
            self.aim(upper, knee, thigh)
            if label in SEATED or label.startswith('squat'):
                knee_position = self.point(knee)
                length = np.linalg.norm(self.centers[self.ids[ankle]] - self.centers[self.ids[knee]])
                ankle_y = self.hip[1] - (.48 if label in SEATED else .90 if label == 'squat-toe' else .94)
                dy = ankle_y - knee_position[1]
                assert abs(dy) < length, (label, side, dy, length)
                horizontal = unit([shin[0], 0, shin[2]])
                shin = horizontal * math.sqrt(length*length-dy*dy) + [0, dy, 0]
            self.aim(knee, ankle, shin)
            bind_upper = self.centers[self.ids[knee]]-self.centers[self.ids[upper]]
            bind_lower = self.centers[self.ids[ankle]]-self.centers[self.ids[knee]]
            target_upper = self.point(knee)-self.point(upper)
            target_lower = self.point(ankle)-self.point(knee)
            native_axis = quaternion_matrix(self.bones[self.ids[knee]]['orientation'])[:, 0]
            upper_deform, bend = hinge_solve(bind_upper, bind_lower, native_axis, target_upper, target_lower)
            native_bend = twist_angle(bend, native_axis)
            bend = axis_rotation(native_axis, min(native_bend, self.bones[self.ids[knee]]['rotationLimits'][0][1]))
            if label == 'balance-r' or label == 'contrapposto-r' and side == 'r':
                # A straight knee supplies no reliable bend plane. Transport the
                # thigh from the tilted pelvis, without twisting the weight-bearing leg.
                parent = self.world()[1][self.parents[self.ids[upper]]]
                upper_deform = between(parent @ bind_upper, target_upper) @ parent
                roll = IDENTITY
            else:
                roll = axis_rotation(bind_upper, twist_angle(upper_deform, bind_upper)*.75)
            self.deform(upper, upper_deform @ roll.T)
            self.delta[self.ids[side+'ThighTwist']] = roll
            self.delta[self.ids[knee]] = bend
            if 'kneel' in label or label.startswith('half'):
                foot_direction = [0, -.015, -1]
                if label == 'half-'+side:
                    foot_direction = [0, -.05, 1]
            elif label == 'tiptoe':
                foot_direction = [0, -.65, .76]
            else:
                foot_direction = [0, -.06, 1]
            bind_direction = self.centers[self.ids[side+'Toe']] - self.centers[self.ids[ankle]]
            if label.startswith('squat'):
                # Keep the bind sole slope and turn the whole foot with the knee.
                yaw = math.degrees(math.atan2(bind_direction[0], bind_direction[2]))
                heading = math.degrees(math.atan2(thigh[0], thigh[2]))
                pitch = 7 if label == 'squat-toe' else -2.5
                transform = axis_rotation([thigh[2], 0, -thigh[0]], pitch) @ axis_rotation([0, 1, 0], heading-yaw)
                if label == 'squat-toe':
                    toe = self.ids[side+'Toe']
                    self.delta[toe] = axis_rotation(quaternion_matrix(self.bones[toe]['orientation'])[:, 0], -pitch)
            elif label == 'contrapposto-r':
                # The bind foot already has a grounded sole. Its ankle-to-toe
                # bone slopes down; flattening that bone lifts the forefoot.
                yaw = math.degrees(math.atan2(bind_direction[0], bind_direction[2]))
                desired = 40 if side == 'l' else -5
                transform = axis_rotation([0, 1, 0], desired-yaw)
            elif label.startswith(('w-sit', 'heel-sit')):
                # A folded shin rolls the foot onto its outer edge. A world-up
                # sole here would add a second, opposing twist at the ankle.
                parent = self.world()[1][self.parents[self.ids[ankle]]]
                foot_direction = [.8 if side == 'l' else -.8, -.05, -.5 if label.startswith('heel-sit') else .15]
                transform = between(parent @ bind_direction, foot_direction) @ parent
            else:
                transform = frame(foot_direction, [0, 1, .1]) @ frame(bind_direction, [0, 1, 0]).T
            self.deform(ankle, transform)
            if label == 'balance-r' and side == 'r':
                self.rotate(ankle, [25, 0, 0])
            self.targets.append({'bone': ankle, 'label': label, 'target': rounded(self.point(ankle)),
                                 'solved': rounded(self.point(ankle)), 'error': 0})

    def hand_frame(self, side):
        direction = unit(self.centers[self.ids[side+'Mid1']] - self.centers[self.ids[side+'Hand']])
        width = self.centers[self.ids[side+'Index1']] - self.centers[self.ids[side+'Pinky1']]
        sign = 1 if side == 'l' else -1
        palm = unit(-sign * np.cross(width, direction))
        return direction, palm

    def hand(self, side, direction, palm, shape, spread=0):
        bind_direction, bind_palm = self.hand_frame(side)
        desired = frame(direction, palm) @ frame(bind_direction, bind_palm).T
        _, transforms = self.world()
        wrist, hand = self.ids[side+'Wrist'], self.ids[side+'Hand']
        inherited = transforms[self.parents[wrist]]
        twist_axis = unit(self.centers[hand]-self.centers[wrist])
        self.delta[wrist] = axis_rotation(twist_axis, twist_angle(inherited.T @ desired, twist_axis)*.8)
        self.deform(side+'Hand', desired)
        sign = 1 if side == 'l' else -1
        splay = {'flat': (-4, 0, 3, 7, -10), 'peace': (-11, 10, 0, 0, -8),
                 'claw': (-12, -3, 5, 13, -20), 'frame': (0, 0, 0, 0, -35),
                 'finger-heart': (3, 0, 0, 0, 22), 'heart': (1, 0, 1, 3, -18)}.get(shape, (-2, 0, 2, 4, -5))
        for finger, flex, fan in zip(('Index', 'Mid', 'Ring', 'Pinky', 'Thumb'), FLEX[shape], splay):
            for segment, degrees in enumerate(flex, 1):
                name = side + finger + str(segment)
                index = self.ids[name]
                direction = unit(self.ends[index] - self.centers[index])
                curl_axis = unit(np.cross(direction, bind_palm))
                curl = axis_rotation(curl_axis, degrees)
                fan_axis = bind_palm if finger == 'Thumb' else bind_direction
                fan_rotation = axis_rotation(fan_axis, sign*(fan+spread)) if segment == 1 else IDENTITY
                self.delta[index] = fan_rotation @ curl
        self.hand_shapes[side] = shape

    def arm(self, side, label, offset=(0, 0, 0)):
        sign = 1 if side == 'l' else -1
        hip, shoulder = self.point('hip'), self.point(side+'Shldr')
        head, neck, chest = self.point('head'), self.point('neck'), self.point('chest_2')
        knee, ankle = self.point(side+'Shin'), self.point(side+'Foot')
        opposite = 'r' if side == 'l' else 'l'
        target, pole = shoulder + [sign*.1, -1.99, .12], shoulder + [sign*1.3, -1, -.4]
        direction, palm, shape = [0, -1, .05], [-sign, 0, .05], 'relaxed'
        if label in {'down', 'down-back', 'down-side', 'hang', 'reach-down'}:
            if label == 'down-side':
                target = hip + [sign*1.18, -.40, .18]
                pole = shoulder + [sign*.65, -1, .10]
            if label == 'down-back':
                target += [0, .04, -.35]
            if label in {'hang', 'reach-down'}:
                target = shoulder + [sign*.12, -1.97, .03]
                pole = shoulder + [sign*.6, -1, .3]
                direction, palm = [0, -1, .03], [0, 0, 1]
        elif label == 'balance-reach':
            target = shoulder + [sign*.55, -.97, 1.62]
            pole = shoulder + [sign*.85, -.55, .65]
            direction, palm, shape = [sign*.13, -.56, .82], [0, -1, -.1], 'flat'
        elif label.startswith('hip'):
            target = hip + [sign*.67, .28, .03]
            pole = shoulder + [sign*1.7, -.6, .3]
            direction, palm = [-sign*.15, -1, .05], [-sign, 0, .15]
            if label == 'hip-front':
                target = hip + [sign*.78, .28, .28]
                pole = shoulder + [sign*1.7, -.65, .1]
                direction, palm, shape = [-sign*.88, .08, .40], [-sign*.4, 0, -.88], 'flat'
            if label == 'hip-wide':
                target += [sign*.12, .07, .03]
                pole += [sign*.25, 0, 0]
        elif label.startswith('hair') or label in {'nape', 'nape-wide', 'nape-high'}:
            target = head + [sign*.34, .15, -.18]
            pole = shoulder + [sign*1.5, .55, -.12]
            direction, palm, shape = [-sign*.3, .65, -.35], [0, 0, 1], 'cup'
            if label == 'hair':
                target += [sign*.1, .12, .12]
            if label == 'hair-high':
                target += [sign*.0, .45, .02]
                pole += [0, .35, 0]
            if label == 'hair-back':
                target += [0, .17, -.18]
            if label == 'nape-wide':
                pole += [sign*.25, -.1, 0]
                target += [0, -.08, -.08]
            if label == 'nape-high':
                target += [sign*.17, .45, .01]
                pole += [sign*.25, .35, 0]
        elif label in {'up', 'stretch', 'v-up', 'v-up-bent', 'out', 'out-low'}:
            vectors = {'up': [sign*.25, 2.08, .02], 'stretch': [sign*.42, 2.02, -.08],
                       'v-up': [sign*1.48, 1.48, .03], 'v-up-bent': [sign*1.5, .95, .08],
                       'out': [sign*2.06, .12, .07], 'out-low': [sign*1.9, -.65, .09]}
            target = shoulder + vectors[label]
            pole = shoulder + [sign*1.4, .65 if label in {'up', 'v-up', 'stretch'} else -.6, .25]
            direction, palm, shape = unit(vectors[label]), [0, 0, 1], 'flat'
        elif label in {'support', 'support-wide', 'support-near', 'elbow-rest', 'floor-front', 'floor-side'}:
            target = hip + [sign*1.02, -.5, -.58]
            pole = shoulder + [sign*.9, -.8, -.4]
            direction, palm, shape = [sign*.75, 0, .65], [0, -1, 0], 'flat'
            if label == 'support' and self.lower_label == 'heel-sit':
                target = hip + [sign*1.2, -.5, -.58]
            if label == 'support' and self.lower_label in {'w-sit-wide', 'heel-sit-wide'}:
                target = hip + [sign*1.22, -.5, -.65]
            if label == 'support-wide':
                target += [sign*.3, 0, .04]
            if label == 'support-near':
                target += [sign*.14, .07, .44]
            if label in {'floor-front', 'floor-side'}:
                target = hip + [sign*.9, -.5, 1.02]
                pole = shoulder + [sign*.95, -1.1, .6]
                if self.lower_label == 'squat-toe':
                    target += [sign*.32, 0, -.57]
                    pole = shoulder + [sign*1.9, -.7, -.3]
                elif self.lower_label == 'w-sit-wide':
                    target = hip + [sign*1.07, -.5, 1.02]
                    pole = shoulder + [sign*1.5, -.75, .45]
                direction = [sign*.25, 0, 1]
                if label == 'floor-side':
                    spread = .46 if self.lower_label == 'squat-wide' else .38
                    target += [sign*spread, 0, -.79]
                    direction = [sign*.75, 0, .65]
                if self.lower_label.startswith('squat'):
                    target[1] = self.point(side+'Toe', True)[1] + (.68 if label == 'floor-front' else .54)
                    direction[1] = -7 if label == 'floor-front' else -1.1
            if label == 'elbow-rest':
                target = hip + [sign*1.28, -.47, .23]
                pole = hip + [sign*1.5, -.32, -.15]
                direction = [sign*.1, .1, 1]
            if self.lower_label.startswith('squat'):
                self.contacts.append({'bone': side+'Mid3', 'point': 'end', 'surface': 'floor',
                                      'offset': [0, -.014, 0], 'role': label})
            else:
                self.contacts.append({'bone': side+'Hand', 'point': 'center', 'surface': 'floor',
                                      'offset': [0, -.07, 0], 'role': label})
        elif label in {'thigh', 'thigh-high', 'knee', 'cross-knee', 'shin', 'ankle'}:
            target = knee + [0, .17, .12]
            pole = shoulder + [sign*.7, -.95, .55]
            direction, palm, shape = [0, -.5, 1], [0, -1, -.2], 'cup'
            if label == 'thigh':
                target = self.point(side+'Thigh')*.65 + knee*.35 + [0, .12, .42]
                if self.lower_label in SEATED or self.lower_label.startswith('squat'):
                    target += [0, .68 if self.lower_label.startswith('squat') else .55, .16]
                    direction, palm, shape = [0, -.13, 1], [0, -1, -.13], 'flat'
            if label == 'thigh-high':
                target = self.point(side+'Thigh')*.8 + knee*.2 + [0, .1, .42]
                direction, palm = [0, -1, .1], [0, 0, -1]
            if label == 'cross-knee':
                target = self.point(opposite+'Shin') + [sign*.1, .31, .16]
                direction = [-sign*.7, -.45, .3]
            if label == 'shin':
                target = knee*.74 + ankle*.26 + [0, .04, .18]
                direction, palm = [0, -1, 0], [0, 0, -1]
            if label == 'ankle':
                target = ankle + [sign*.02, .22, .1]
                direction, palm = [0, -.8, .3], [-sign, 0, -.1]
            if label in {'thigh', 'thigh-high'} and self.lower_label not in SEATED and not self.lower_label.startswith('squat'):
                direction, palm = [0, -1, .08], [0, 0, -1]
            if label == 'knee' and self.lower_label == 'wide-soft':
                direction, palm = [0, -1, .08], [0, 0, -1]
            target -= unit(direction)*.55
            self.contacts.append({'bone': side+'Hand', 'point': 'end', 'surface': label,
                                  'targetBone': opposite+'Shin' if label == 'cross-knee' else side+('Foot' if label == 'ankle' else 'Shin')})
        elif label in {'chin', 'cheek', 'neck', 'chest', 'rear'}:
            target = head + [sign*.26, -.05, .4]
            pole = shoulder + [sign*.32, -1.05, .65]
            direction, palm, shape = [-sign*.15, .8, .25], [0, 0, -1], 'cup'
            if label == 'cheek':
                target = head + [sign*.4, .22, .36]
                direction, palm = [0, .9, .1], [-sign, 0, -.2]
            if label == 'neck':
                target = neck + [sign*.23, .02, .3]
                pole = shoulder + [sign*1.2, -.4, .6]
                direction = [-sign*.35, .7, .2]
            if label == 'chest':
                target = chest + [sign*.28, .1, .65]
                pole = shoulder + [sign*.55, -1.12, .45]
                direction, palm = [-sign*.85, .45, 0], [0, 0, -1]
            if label == 'rear':
                target = hip + [sign*.28, .5, -.48]
                pole = shoulder + [sign*.55, -1, -.6]
                direction, palm = [0, -1, .15], [0, 0, 1]
        elif label in {'prone-rest', 'pillow'}:
            target = head + [sign*.35, -.22, .35]
            pole = shoulder + [sign*.85, .65, .3]
            direction, palm, shape = [-sign*.9, -.2, 0], [0, 0, 1], 'flat'
            if label == 'prone-rest':
                target = chest + [sign*.25, .25, .75]
                pole = shoulder + [sign*.4, -.7, .75]
                direction = [0, 1, 0]
        else:
            target, pole, direction, palm, shape = self.gesture(side, label, hip, shoulder, head, chest)
        target += offset
        self.ik(side, target, pole, label)
        self.hand(side, direction, palm, shape)

    def gesture(self, side, label, hip, shoulder, head, chest):
        sign = 1 if side == 'l' else -1
        target = head + [sign*.4, .1, .5]
        pole = shoulder + [sign*.55, -.85, .7]
        direction, palm, shape = [0, 1, 0], [0, 0, 1], 'flat'
        if label == 'heart':
            target = chest + [sign*.28, .02, .79]
            pole = shoulder + [sign*1.3, -.65, .55]
            direction, shape = [-sign*.65, .76, 0], 'heart'
        elif label == 'heart-overhead':
            target = head + [sign*.57, 1.05, .04]
            pole = shoulder + [sign*1.55, .95, .03]
            direction, shape = [-sign*.76, .64, 0], 'heart'
        elif label in {'finger-heart', 'half-heart'}:
            target = head + [sign*.56, .12 if label == 'finger-heart' else -.05, .56]
            direction, shape = [-sign*.12, 1, 0], 'finger-heart' if label == 'finger-heart' else 'heart'
        elif label == 'peace-chin':
            target = head + [sign*.39, -.28, .6]
            direction, shape = [sign*.2, .98, 0], 'peace'
        elif label == 'gyaru':
            target = head + [sign*.68, .58, .36]
            pole = shoulder + [sign*1.45, .65, .15]
            direction, palm, shape = [sign*.08, -1, .03], [0, 0, -1], 'peace'
        elif label == 'fist-cheek':
            target = head + [sign*.45, .02, .48]
            pole = shoulder + [sign*.22, -1, .65]
            direction, palm, shape = [0, 1, -.1], [-sign, 0, -.05], 'fist'
        elif label == 'bunny':
            target = head + [sign*.39, .86, -.02]
            pole = shoulder + [sign*1.55, .47, .12]
            direction, shape = [sign*.06, 1, 0], 'flat'
        elif label in {'cat-high', 'cat-low', 'claw'}:
            target = head + [sign*.72, -.02, .74] if label != 'cat-low' else chest + [sign*.85, .1, .75]
            direction, shape = [0, .75, .45], 'claw' if label == 'claw' else 'cat'
            if label.startswith('cat'):
                direction, palm = [0, -.65, .75], [0, .75, .65]
        elif label == 'shush':
            target = head + [0, -.27, .65]
            direction, palm, shape = [0, 1, -.03], [0, 0, -1], 'index'
        elif label == 'cover-eye':
            target = head + [-sign*.08, .35, .57]
            pole = shoulder + [sign*1.45, .15, .8]
            direction, shape = [-sign, .08, 0], 'peace'
        elif label == 'kiss':
            target = head + [sign*.12, -.03, .67]
            direction, palm = [-sign*.5, .7, -.12], [0, 0, -1]
        elif label == 'flower':
            target = head + [sign*.26, -.38, .46]
            direction, palm, shape = [sign*.7, .6, 0], [0, .3, .95], 'flat'
        elif label == 'poke':
            target = self.point(side+'CheekUpperInner', True) + [sign*.52, -.42, .11]
            pole = shoulder + [sign*.14, -1, .7]
            direction, palm, shape = [-sign*.85, .52, 0], [0, 0, -1], 'index'
        elif label == 'cross-waist':
            target = chest + [-sign*.28, -.6, 1.03]
            pole = shoulder + [sign*.32, -1.15, 1]
            direction, palm, shape = [-sign, .27, -.09], [0, .32, -1], 'cup'
        elif label == 'mouth-paw':
            target = head + [sign*.18, -.09, .58]
            direction, palm, shape = [-sign*.1, 1, -.1], [0, 0, -1], 'cat'
        elif label == 'prayer':
            target = head + [sign*.075, -.16, .61]
            direction, palm, shape = [0, 1, .08], [-sign, 0, 0], 'flat'
        elif label in {'hug-low', 'hug-high'}:
            target = chest + [-sign*.7, -.48 if label == 'hug-low' else -.16, .45]
            pole = shoulder + [sign*.24, -1.15, .58]
            direction, palm, shape = [-sign, .22, -.05], [0, 0, -1], 'cup'
        elif label in {'frame-low', 'frame-high'}:
            target = head + [sign*.65, -.18 if label == 'frame-low' else .45, .7]
            direction, palm, shape = [0, 1 if label == 'frame-low' else -1, 0], [0, 0, -1], 'frame'
        elif label == 'ear':
            target = head + [sign*.47, .27, -.06]
            pole = shoulder + [sign*1.5, .13, -.1]
            direction, palm, shape = [0, 1, -.05], [-sign, 0, 0], 'cup'
        elif label == 'cup':
            target = head + [sign*.39, -.13, .37]
            direction, palm, shape = [0, 1, .03], [-sign, 0, -.1], 'cup'
        elif label == 'salute':
            target = head + [sign*.52, .56, .43]
            pole = shoulder + [sign*1.6, .12, .3]
            direction, palm, shape = [-sign*.85, .35, 0], [0, -.4, -.9], 'flat'
        elif label == 'point-camera':
            target = shoulder + [0, -.08, 2.05]
            pole = shoulder + [sign*.4, -.5, 1]
            direction, palm, shape = [0, 0, 1], [0, -1, 0], 'index'
        elif label == 'yawn':
            target = head + [sign*.12, .02, .58]
            direction, palm, shape = [-sign*.8, .25, -.1], [0, 0, -1], 'cup'
        elif label == 'peek':
            target = head + [sign*.25, .05, .61]
            direction, palm, shape = [sign*.12, 1, -.02], [0, 0, -1], 'flat'
        else:
            raise ValueError(label)
        return target, pole, direction, palm, shape

    def build(self, metadata, settings):
        self.delta, self.targets, self.contacts, self.hand_shapes = {}, [], [], {}
        self.lower_label = settings.get('lower', 'stand')
        self.rotate('hip', settings.get('hip', [0, 0, 0]))
        torso = np.asarray(settings.get('torso', [0, 0, 0]))
        fractions = (.85, .1, .035, .015) if abs(torso[0]) > 30 else (.5, .25, .18, .07)
        for name, fraction in zip(('abdomenLower', 'abdomen2', 'chest', 'chest_2'), fractions):
            self.rotate(name, torso * fraction)
        head = np.asarray(settings.get('head', [0, 0, 0]))
        for name, fraction in [('neck', .4), ('neck_2', .35), ('head', .25)]:
            self.rotate(name, head * fraction)
        self.lower(self.lower_label)
        # Lower the reaching shoulder through the native collar pivot.
        for side, arm in zip(('r', 'l'), settings['arms']):
            if arm == 'cross-waist':
                self.aim(side+'Collar', side+'Shldr', [1 if side == 'l' else -1, -.38, .48])
            if arm.startswith(('support', 'floor-')) or arm == 'elbow-rest':
                collar = self.point(side+'Collar')
                shoulder = self.point(side+'Shldr')
                self.aim(side+'Collar', side+'Shldr', unit(shoulder-collar) + [0, -1.4 if self.lower_label.startswith('squat') else -.7, .12])
        for side, arm in zip(('r', 'l'), settings['arms']):
            self.arm(side, arm, settings.get('arm_offset', (0, 0, 0)))
        root_angles = list(settings.get('root', [0, 0, 0]))
        root_rotation = euler_rotation(root_angles)
        positions, transforms = self.world()
        if root_angles != [0, 0, 0]:
            support_names = ['hip', 'chest', 'head'] if root_angles[0] else ['hip', 'chest', 'rThigh', 'lThigh']
            for name in support_names:
                self.contacts.append({'bone': name, 'point': 'center', 'surface': 'floor',
                                      'offset': [0, -.33 if name == 'hip' else -.25, 0], 'role': 'body-support'})
        elif self.lower_label in SEATED or self.lower_label == 'lifted-both':
            self.contacts.append({'bone': 'hip', 'point': 'center', 'surface': 'floor',
                                  'offset': [0, -.52, 0], 'role': 'seat'})
        if 'kneel' in self.lower_label or self.lower_label.startswith('half'):
            for side in ('r', 'l'):
                if self.lower_label != 'half-'+side:
                    self.contacts.append({'bone': side+'Shin', 'point': 'center', 'surface': 'floor',
                                          'offset': [0, -.14, 0], 'role': 'knee'})
        if self.lower_label != 'lifted-both' and root_angles == [0, 0, 0]:
            for side in ('r', 'l'):
                if self.lower_label == 'kick-l' and side == 'l' or self.lower_label == 'balance-r' and side == 'r' or self.lower_label == 'legs-up':
                    continue
                self.contacts.append({'bone': side+'Toe', 'point': 'end', 'surface': 'floor',
                                      'offset': [0, -.04, 0], 'role': 'foot'})
        def root_point(point):
            return self.hip + root_rotation @ (point-self.hip)
        floor = []
        for contact in self.contacts:
            index = self.ids[contact['bone']]
            point = positions[index] + (transforms[index] @ (self.ends[index]-self.centers[index]) if contact['point'] == 'end' else 0)
            contact['position'] = rounded(root_point(point) + np.asarray(contact.get('offset', [0, 0, 0])))
            if contact['surface'] == 'floor':
                floor.append(contact['position'][1])
        translation = [0, -min(floor), 0]
        for contact in self.contacts:
            contact['position'][1] = round(contact['position'][1]+translation[1], 6)
            contact['tolerance'] = .12 if contact['surface'] == 'floor' else .2
        for target in self.targets:
            for key in ('target', 'solved', 'pole'):
                if key in target:
                    target[key] = rounded(root_point(np.asarray(target[key])) + translation)
        rotations = {self.bones[index]['id']: euler_angles(matrix) for index, matrix in sorted(self.delta.items())}
        maximum_error = max(target['error'] for target in self.targets)
        result = {'id': metadata['id'], 'name': metadata['zh'], 'nameEn': metadata['en'],
                  'category': metadata['cat'], 'series': 'upper' if metadata['id'].startswith('upper') else 'full',
                  'frame': 'bindWorld', 'rotations': rotations,
                  'root': {'rotation': root_angles, 'translation': rounded(translation)},
                  'contacts': self.contacts, 'targets': self.targets,
                  'hands': self.hand_shapes,
                  'camera': {'angle': .35, 'pitch': 1.0} if metadata['cat'] == '躺卧' and root_angles[0] else
                            {'angle': 0, 'pitch': .08 if metadata['id'].startswith('upper') else .24 if root_angles != [0, 0, 0] else .15},
                  'reference': 'https://posewear.pages.dev/#'+metadata['id'],
                  'thumbnail': 'assets/mella/pose-thumbnails/'+metadata['id']+'.webp'}
        world_positions = np.array([root_point(point)+translation for point in positions])
        world_ends = np.array([root_point(point + transform @ (end-bind))+translation
                               for point, transform, end, bind in zip(positions, transforms, self.ends, self.centers)])
        return result, {'id': metadata['id'], 'maximumTargetError': maximum_error,
                        'points': world_positions.tolist(), 'ends': world_ends.tolist()}


def verify(poses, rig):
    assert len(poses) == 98
    assert len({pose['id'] for pose in poses}) == 98
    assert sum(pose['series'] == 'full' for pose in poses) == 73
    assert sum(pose['series'] == 'upper' for pose in poses) == 25
    assert len({json.dumps([pose['rotations'], pose['root']], sort_keys=True) for pose in poses}) == 98
    bone_names = {bone['id'] for bone in rig['bones']}
    for pose in poses:
        assert set(pose['rotations']) <= bone_names
        numeric = [value for angles in pose['rotations'].values() for value in angles]
        numeric += pose['root']['rotation'] + pose['root']['translation']
        assert all(math.isfinite(value) for value in numeric), pose['id']
        assert len(pose['contacts']) > 0
        assert max(target['error'] for target in pose['targets']) < .025, pose['id']
        assert all(len(angles) == 3 for angles in pose['rotations'].values())
        for side in ('r', 'l'):
            assert all(side+finger+str(segment) in pose['rotations']
                       for finger in ('Thumb', 'Index', 'Mid', 'Ring', 'Pinky') for segment in (1, 2, 3))
    return {'result': 'PASS', 'count': len(poses), 'full': 73, 'upper': 25,
            'distinctTransforms': 98, 'fingerJointsPerPose': 30,
            'maximumWristTargetError': max(target['error'] for pose in poses for target in pose['targets']),
            'unreachableTargets': [{'id': pose['id'], **target} for pose in poses for target in pose['targets'] if target['error'] > .025]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--catalog', type=Path, required=True)
    parser.add_argument('--rig', type=Path, default=ROOT/'assets/mella/rig.json')
    parser.add_argument('--out', type=Path, default=ROOT/'assets/mella/poses.json')
    parser.add_argument('--diagnostics', type=Path)
    arguments = parser.parse_args()
    catalog = json.loads(arguments.catalog.read_text(encoding='utf-8'))
    rig = json.loads(arguments.rig.read_text(encoding='utf-8'))
    poses, skeletons = [], []
    builder = PoseBuilder(rig)
    for metadata in catalog:
        number = int(metadata['id'].rsplit('P', 1)[1])
        settings = UPPER[number] if metadata['id'].startswith('upper') else FULL[number]
        pose, skeleton = builder.build(metadata, settings)
        poses.append(pose)
        skeletons.append(skeleton)
    report = verify(poses, rig)
    output = {'version': 1, 'coordinateSystem': '+Y up, +Z front, +X character left',
              'rotationConvention': 'bindWorld intrinsic XYZ degrees; localRest * (bindWorld^-1 * delta * bindWorld)',
              'sourceCatalogSha256': hashlib.sha256(arguments.catalog.read_bytes()).hexdigest(), 'poses': poses}
    arguments.out.write_text(json.dumps(output, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    assert json.loads(arguments.out.read_text(encoding='utf-8')) == output
    if arguments.diagnostics:
        arguments.diagnostics.mkdir(parents=True, exist_ok=True)
        for name, content in [('pose-verification.json', report), ('pose-skeletons.json', {'bones': rig['bones'], 'poses': skeletons})]:
            path = arguments.diagnostics/name
            path.write_text(json.dumps(content, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
            assert json.loads(path.read_text(encoding='utf-8')) == content
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
