import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ChangeRoleDto } from './dto/change-role.dto';
import { FcmTokenDto } from './dto/fcm-token.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { Roles } from '../auth/roles.decorator';
import { Role } from '../auth/roles.enum';
import { PaginationQueryDto } from 'src/common/dto/pagination-query.dto';
import { OwnershipGuard } from '../common/guards/ownership.guard';
import { ParseMongoIdPipe } from 'src/common/pipes/parse-mongo-id.pipe';

interface AuthenticatedUserRequest {
  user: {
    userId: string;
    email: string;
    role: string;
  };
}

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @ApiOperation({ summary: 'Obtener todos los usuarios (Solo Admin)' })
  @Roles(Role.ADMIN)
  @Get()
  findAll(@Query() paginationQuery: PaginationQueryDto) {
    return this.usersService.findAll(paginationQuery);
  }

  @ApiOperation({
    summary: 'Crear un usuario directamente desde administración (Solo Admin)',
  })
  @ApiResponse({ status: 201, description: 'Usuario creado correctamente.' })
  @ApiResponse({
    status: 403,
    description:
      'Requiere rol ADMIN. El registro público usa POST /auth/register.',
  })
  @Roles(Role.ADMIN)
  @Post()
  create(@Body() createUserDto: CreateUserDto) {
    return this.usersService.create(createUserDto);
  }

  @Post('fcm-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Registrar un token de dispositivo Firebase Cloud Messaging (FCM) para notificaciones push',
  })
  @ApiResponse({
    status: 200,
    description: 'Token FCM registrado en el perfil del usuario.',
  })
  registerFcmToken(
    @Req() req: AuthenticatedUserRequest,
    @Body() dto: FcmTokenDto,
  ) {
    return this.usersService.registerFcmToken(req.user.userId, dto.token);
  }

  @Delete('fcm-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Eliminar un token FCM del perfil del usuario (ej. al cerrar sesión en un dispositivo)',
  })
  @ApiResponse({
    status: 200,
    description: 'Token FCM removido del perfil del usuario.',
  })
  removeFcmToken(
    @Req() req: AuthenticatedUserRequest,
    @Body() dto: FcmTokenDto,
  ) {
    return this.usersService.removeFcmToken(req.user.userId, dto.token);
  }

  @Delete('me')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Eliminar y anonimizar la cuenta propia del usuario autenticado (Compliance Google Play Store)',
  })
  @ApiResponse({
    status: 200,
    description:
      'Cuenta anonimizada, sesiones revocadas y datos personales eliminados.',
  })
  @ApiResponse({
    status: 409,
    description: 'Existen pedidos activos en curso que impiden la eliminación.',
  })
  deleteMyAccount(
    @Req() req: AuthenticatedUserRequest,
    @Body() dto?: DeleteAccountDto,
  ) {
    return this.usersService.deleteOwnAccount(req.user.userId, dto);
  }

  @ApiOperation({ summary: 'Obtener un usuario por ID (Admin o dueño)' })
  @UseGuards(OwnershipGuard)
  @Get(':id')
  findOne(@Param('id', ParseMongoIdPipe) id: string) {
    return this.usersService.findOne(id);
  }

  @ApiOperation({ summary: 'Actualizar un usuario por ID (Admin o dueño)' })
  @UseGuards(OwnershipGuard)
  @Patch(':id')
  update(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() updateUserDto: UpdateUserDto,
  ) {
    return this.usersService.update(id, updateUserDto);
  }

  @ApiOperation({ summary: 'Eliminar un usuario por ID (Solo Admin)' })
  @Roles(Role.ADMIN)
  @Delete(':id')
  remove(@Param('id', ParseMongoIdPipe) id: string) {
    return this.usersService.remove(id);
  }

  @Patch(':id/role')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Cambiar el rol de un usuario (Solo ADMIN)' })
  @ApiParam({ name: 'id', description: 'ID del usuario' })
  changeRole(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: ChangeRoleDto,
  ) {
    return this.usersService.changeRole(id, dto.role);
  }
}
