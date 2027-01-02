// SPDX-License-Identifier: Apache-2.0
// Every icon the apps use, so that one thing has one picture: Phosphor, one colour, the colour of the text
// beside it. They are decoration and hidden from screen readers; the text says the same.
import type { IconProps as PhosphorProps } from '@phosphor-icons/react';
import { SquaresFourIcon as SquaresFour } from '@phosphor-icons/react/dist/ssr/SquaresFour';
import { BuildingsIcon as Buildings } from '@phosphor-icons/react/dist/ssr/Buildings';
import { IdentificationBadgeIcon as IdentificationBadge } from '@phosphor-icons/react/dist/ssr/IdentificationBadge';
import { UserMinusIcon as UserMinus } from '@phosphor-icons/react/dist/ssr/UserMinus';
import { ArrowLeftIcon as ArrowLeft } from '@phosphor-icons/react/dist/ssr/ArrowLeft';
import { WarningCircleIcon as WarningCircle } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { ProhibitIcon as Prohibit } from '@phosphor-icons/react/dist/ssr/Prohibit';
import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { CaretRightIcon as CaretRight } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { CheckCircleIcon as CheckCircle } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { XCircleIcon as XCircle } from '@phosphor-icons/react/dist/ssr/XCircle';
import { CopyIcon as Copy } from '@phosphor-icons/react/dist/ssr/Copy';
import { ArrowSquareOutIcon as ArrowSquareOut } from '@phosphor-icons/react/dist/ssr/ArrowSquareOut';
import { KeyIcon as Key } from '@phosphor-icons/react/dist/ssr/Key';
import { LinkSimpleIcon as LinkSimple } from '@phosphor-icons/react/dist/ssr/LinkSimple';
import { LockIcon as Lock } from '@phosphor-icons/react/dist/ssr/Lock';
import { SignInIcon as SignIn } from '@phosphor-icons/react/dist/ssr/SignIn';
import { SignOutIcon as SignOut } from '@phosphor-icons/react/dist/ssr/SignOut';
import { EnvelopeSimpleIcon as EnvelopeSimple } from '@phosphor-icons/react/dist/ssr/EnvelopeSimple';
import { PencilSimpleIcon as PencilSimple } from '@phosphor-icons/react/dist/ssr/PencilSimple';
import { PlusIcon as Plus } from '@phosphor-icons/react/dist/ssr/Plus';
import { ArrowClockwiseIcon as ArrowClockwise } from '@phosphor-icons/react/dist/ssr/ArrowClockwise';
import { ClockCounterClockwiseIcon as ClockCounterClockwise } from '@phosphor-icons/react/dist/ssr/ClockCounterClockwise';
import { MagnifyingGlassIcon as MagnifyingGlass } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { GearSixIcon as GearSix } from '@phosphor-icons/react/dist/ssr/GearSix';
import { WarningIcon as Warning } from '@phosphor-icons/react/dist/ssr/Warning';
import { ShieldCheckIcon as ShieldCheck } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { ArrowUUpLeftIcon as ArrowUUpLeft } from '@phosphor-icons/react/dist/ssr/ArrowUUpLeft';
import { UserIcon as User } from '@phosphor-icons/react/dist/ssr/User';
import { UserCheckIcon as UserCheck } from '@phosphor-icons/react/dist/ssr/UserCheck';
import { UserPlusIcon as UserPlus } from '@phosphor-icons/react/dist/ssr/UserPlus';
import { UsersIcon as Users } from '@phosphor-icons/react/dist/ssr/Users';
import { ListIcon as List } from '@phosphor-icons/react/dist/ssr/List';
import { CaretDownIcon as CaretDown } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { SunIcon as Sun } from '@phosphor-icons/react/dist/ssr/Sun';
import { MoonIcon as Moon } from '@phosphor-icons/react/dist/ssr/Moon';
import { DesktopIcon as Desktop } from '@phosphor-icons/react/dist/ssr/Desktop';
import { EnvelopeSimpleOpenIcon as EnvelopeSimpleOpen } from '@phosphor-icons/react/dist/ssr/EnvelopeSimpleOpen';
import { EyeIcon as Eye } from '@phosphor-icons/react/dist/ssr/Eye';
import { EyeSlashIcon as EyeSlash } from '@phosphor-icons/react/dist/ssr/EyeSlash';
import { DotsSixVerticalIcon as DotsSixVertical } from '@phosphor-icons/react/dist/ssr/DotsSixVertical';
import { FolderSimpleIcon as FolderSimple } from '@phosphor-icons/react/dist/ssr/FolderSimple';
import { ImageSquareIcon as ImageSquare } from '@phosphor-icons/react/dist/ssr/ImageSquare';
import { TrashIcon as Trash } from '@phosphor-icons/react/dist/ssr/Trash';
import { TreeStructureIcon as TreeStructure } from '@phosphor-icons/react/dist/ssr/TreeStructure';
import type { ComponentType } from 'react';

export interface IconProps {
	readonly className?: string | undefined;
	/** "fill" marks the open one of several. */
	readonly weight?: 'regular' | 'fill' | undefined;
}
export type Icon = ComponentType<IconProps>;

function decoration(Picture: ComponentType<PhosphorProps>): Icon {
	return function DecorativeIcon({ className, weight = 'regular' }: IconProps) {
		return <Picture aria-hidden="true" className={className ?? ''} weight={weight} />;
	};
}

/** Points along the text, so it turns around in a language written from right to left. */
function directional(Picture: ComponentType<PhosphorProps>): Icon {
	return function DirectionalIcon({ className = '', weight = 'regular' }: IconProps) {
		return (
			<Picture
				aria-hidden="true"
				className={`rtl:-scale-x-100 ${className}`}
				weight={weight}
			/>
		);
	};
}

export const ApplicationsIcon = /* @__PURE__ */ decoration(SquaresFour);
export const BackIcon = /* @__PURE__ */ directional(ArrowLeft);
export const AlertIcon = /* @__PURE__ */ decoration(WarningCircle);
export const DisableIcon = /* @__PURE__ */ decoration(Prohibit);
export const DoneIcon = /* @__PURE__ */ decoration(Check);
export const SeparatorIcon = /* @__PURE__ */ directional(CaretRight);
export const SuccessIcon = /* @__PURE__ */ decoration(CheckCircle);
export const FailureIcon = /* @__PURE__ */ decoration(XCircle);
export const CopyIcon = /* @__PURE__ */ decoration(Copy);
export const OpenIcon = /* @__PURE__ */ decoration(ArrowSquareOut);
export const KeyIcon = /* @__PURE__ */ decoration(Key);
export const LinkIcon = /* @__PURE__ */ decoration(LinkSimple);
export const PasswordIcon = /* @__PURE__ */ decoration(Lock);
export const SignInIcon = /* @__PURE__ */ decoration(SignIn);
export const SignOutIcon = /* @__PURE__ */ directional(SignOut);
export const MailIcon = /* @__PURE__ */ decoration(EnvelopeSimple);
export const EditIcon = /* @__PURE__ */ decoration(PencilSimple);
export const AddIcon = /* @__PURE__ */ decoration(Plus);
export const RefreshIcon = /* @__PURE__ */ decoration(ArrowClockwise);
export const AuditIcon = /* @__PURE__ */ decoration(ClockCounterClockwise);
export const SearchIcon = /* @__PURE__ */ decoration(MagnifyingGlass);
export const SettingsIcon = /* @__PURE__ */ decoration(GearSix);
export const DangerIcon = /* @__PURE__ */ decoration(Warning);
export const SecureIcon = /* @__PURE__ */ decoration(ShieldCheck);
export const UndoIcon = /* @__PURE__ */ decoration(ArrowUUpLeft);
export const ProfileIcon = /* @__PURE__ */ decoration(User);
export const EnableIcon = /* @__PURE__ */ decoration(UserCheck);
export const NewUserIcon = /* @__PURE__ */ decoration(UserPlus);
export const RemoveUserIcon = /* @__PURE__ */ decoration(UserMinus);
export const OrganizationIcon = /* @__PURE__ */ decoration(Buildings);
export const TeamIcon = /* @__PURE__ */ decoration(IdentificationBadge);
export const UsersIcon = /* @__PURE__ */ decoration(Users);
export const MenuIcon = /* @__PURE__ */ decoration(List);
export const MoreIcon = /* @__PURE__ */ decoration(CaretDown);
export const LightIcon = /* @__PURE__ */ decoration(Sun);
export const DarkIcon = /* @__PURE__ */ decoration(Moon);
export const SystemIcon = /* @__PURE__ */ decoration(Desktop);
export const ShowIcon = /* @__PURE__ */ decoration(Eye);
export const HideIcon = /* @__PURE__ */ decoration(EyeSlash);
export const MailSentIcon = /* @__PURE__ */ decoration(EnvelopeSimpleOpen);
export const MoveIcon = /* @__PURE__ */ decoration(DotsSixVertical);
export const GroupIcon = /* @__PURE__ */ decoration(FolderSimple);
export const PictureIcon = /* @__PURE__ */ decoration(ImageSquare);
export const DeleteIcon = /* @__PURE__ */ decoration(Trash);
export const RolesIcon = /* @__PURE__ */ decoration(TreeStructure);
